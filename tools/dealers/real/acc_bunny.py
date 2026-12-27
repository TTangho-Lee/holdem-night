# 토끼귀 머리띠(빨간 벨벳 귀 + 크리스마스 장식)를 실사풍 몸(body.bin)에 붙임: 머리 뼈(Bip01_Head)에 100%, 색은 skin.jpg 의 빈 칸에 칠함
# python3 acc_bunny.py <real 폴더>
import sys, json, numpy as np
sys.path.insert(0, '/home/user/dz/tools'); from f08 import load
from PIL import Image
R_ = sys.argv[1]
j = json.load(open(f'{R_}/body.json')); buf = open(f'{R_}/body.bin', 'rb').read()
at = lambda k, T, c: np.frombuffer(buf, T, j['layout'][k][1] // np.dtype(T).itemsize, j['layout'][k][0]).reshape(-1, c).copy() if c > 1 else np.frombuffer(buf, T, j['layout'][k][1] // np.dtype(T).itemsize, j['layout'][k][0]).copy()
pos, nrm, uv, sw, si, ind = at('pos', np.float32, 3), at('nrm', np.float32, 3), at('uv', np.float32, 2), at('sw', np.float32, 4), at('si', np.uint16, 4), at('ind', np.uint32, 1)
HI = j['bones'].index('Bip01_Head')
# 머리 겉면 = 실사풍 머리 점 + F08 머리카락·머리 덩어리
_used = np.zeros(len(pos), bool); _used[ind] = True
hv = pos[(si[:, 0] == HI) & (sw[:, 0] > 0.9) & _used]  # 지운 예전 장식 점은 빼고
import os
if os.environ.get('HAIRPTS'): hair = np.load(os.environ['HAIRPTS']).astype(np.float32); hair = hair[(hair[:, 1] > 150) & (np.linalg.norm(hair - np.array([0, 160, -1.5]), axis=1) < 13.5)]  # 머리에 붙은 부분만 (늘어진 가닥 빼고)   # 새 머리카락(real/hair.bin) 점
else: F = load(); Pf = F['P'].astype(np.float32); hair = Pf[(F['mat'] == 2) | ((F['mat'] == 1) & (Pf[:, 1] > 150))]
S = np.concatenate([hv, hair])
zb = -3.0; c = np.array([0, 158.0, zb])
slab = S[np.abs(S[:, 2] - zb) < 1.5]
BE = float(os.environ.get("BAND_END", 100)); th = np.radians(np.arange(-BE, BE + 1, 2.0))
ang = np.arctan2(slab[:, 0] - c[0], slab[:, 1] - c[1]); rad = np.hypot(slab[:, 0] - c[0], slab[:, 1] - c[1])
Rt = np.array([rad[np.abs(ang - t) < np.radians(4)].max() for t in th]) + float(os.environ.get("BAND_GAP", 0.3))
for _ in range(int(os.environ.get("BAND_SMOOTH", 3))): Rt[1:-1] = (Rt[:-2] + Rt[1:-1] * 2 + Rt[2:]) / 4
Rof = lambda t: np.interp(t, th, Rt)
V, UVs, I = [], [], []
def add(P, Uv, T):
    o = sum(len(p) for p in V); V.append(np.asarray(P, np.float32)); UVs.append(np.asarray(Uv, np.float32)); I.append(np.asarray(T, np.uint32) + o)
# --- 텍스처 칸: 빈 자리 찾기 (모든 딜러가 같은 MH UV)
b = np.load('/home/user/rt/bake_tex.npz'); cov = np.zeros((2048, 2048), bool); cov[b['Y'], b['X']] = True
from scipy.ndimage import binary_dilation, uniform_filter
busy = binary_dilation(cov, iterations=6); ok = uniform_filter((~busy).astype(np.float32), 72) > 0.999
ok[:48, :] = ok[-48:, :] = ok[:, :48] = ok[:, -48:] = False
ys, xs = np.where(ok); k = np.argmin(ys * 3000 + xs); cy, cx = ys[k], xs[k]   # 72px 빈 칸의 가운데
x0, y0 = cx - 32, cy - 32
img = np.asarray(Image.open(f'{R_}/skin.jpg').convert('RGB')).copy()
RED, INNER, GOLD, GREEN, WHITE = (150, 14, 24), (232, 128, 140), (214, 170, 70), (30, 96, 46), (236, 232, 228)
for i in range(64): img[y0:y0 + 16, x0 + i] = np.array(RED) * (1 - i / 63) + np.array(INNER) * (i / 63)   # 바깥 → 귀 안쪽
img[y0 + 16:y0 + 32, x0:x0 + 64] = GOLD; img[y0 + 32:y0 + 48, x0:x0 + 64] = GREEN; img[y0 + 48:y0 + 64, x0:x0 + 64] = WHITE
rng = np.random.default_rng(1); img[y0:y0 + 16, x0:x0 + 64] = np.clip(img[y0:y0 + 16, x0:x0 + 64] + rng.normal(0, 4, (16, 64, 1)), 0, 255)  # 벨벳 결
Image.fromarray(img.astype(np.uint8)).save(f'{R_}/skin.jpg', quality=90)
uvpt = lambda px, py: [(x0 + px + 0.5) / 2048, 1 - (y0 + py + 0.5) / 2048]
grad = lambda t: uvpt(2 + 59 * float(np.clip(t, 0, 1)), 8)
# --- 머리띠: 머리 위 둥근 띠 (단면 타원: 두께 0.4, 폭 1.1)
ts = np.radians(np.arange(-92, 93, 3.0)); n8 = 10
P, U, T = [], [], []
for a in ts:
    d = np.array([np.sin(a), np.cos(a), 0]); R = Rof(a)
    for q in range(n8):
        ph = 2 * np.pi * q / n8; P.append(c + d * (R + 0.2 + 0.2 * np.cos(ph)) + np.array([0, 0, 0.55 * np.sin(ph)])); U.append(grad(0))
for i in range(len(ts) - 1):
    for q in range(n8):
        a0, a1, b0, b1 = i * n8 + q, i * n8 + (q + 1) % n8, (i + 1) * n8 + q, (i + 1) * n8 + (q + 1) % n8
        T += [[a0, b0, a1], [a1, b0, b1]]
add(P, U, T)
# --- 귀: 납작한 긴 타원체, 바깥쪽으로 벌리고 뒤로 살짝 눕히고 끝은 앞으로 조금 굽힘. 앞면 가운데는 밝은 안쪽 색
def rot(axis, a):
    axis = np.asarray(axis, float) / np.linalg.norm(axis); x, y, z = axis; C, Sn = np.cos(a), np.sin(a)
    return np.array([[C + x * x * (1 - C), x * y * (1 - C) - z * Sn, x * z * (1 - C) + y * Sn], [y * x * (1 - C) + z * Sn, C + y * y * (1 - C), y * z * (1 - C) - x * Sn], [z * x * (1 - C) - y * Sn, z * y * (1 - C) + x * Sn, C + z * z * (1 - C)]])
import os
LEN, WID, THK = (float(os.environ.get(k, v)) for k, v in (('EAR_LEN', 13.5), ('EAR_WID', 3.3), ('EAR_THK', 0.9)))   # 가까이서도 토끼귀로 보이게 넓고 도톰하게
nv, nu = 24, 16
for side in (-1, 1):
    a = np.radians(float(os.environ.get('EAR_ANG', 27)) * side); d = np.array([np.sin(a), np.cos(a), 0]); base = c + d * (Rof(a) + 0.15)
    M = rot([0, 0, 1], -np.radians(10) * side) @ rot([1, 0, 0], -np.radians(8))   # 벌리기 · 뒤로 눕히기
    up = M @ d; sd = M @ np.array([np.cos(a), -np.sin(a), 0]); fw = np.cross(sd, up); fw *= np.sign(fw[2]) / np.linalg.norm(fw)
    P, U, T = [], [], []
    for iv in range(nv + 1):
        v = iv / nv; w = WID * np.sin(np.pi * (0.1 + 0.9 * v)) ** 0.7 * (0.55 + 0.45 * np.sin(np.pi * min(v * 1.6, 1) / 2)); t = THK * np.sqrt(max(np.sin(np.pi * v), 0.05))
        bend = np.radians(18) * v ** 2   # 끝을 앞으로
        ax = up * np.cos(bend) + fw * np.sin(bend); f2 = fw * np.cos(bend) - up * np.sin(bend)
        ctr = base + up * 0 + sum((up * np.cos(np.radians(18) * (k / nv) ** 2) + fw * np.sin(np.radians(18) * (k / nv) ** 2)) * (LEN / nv) for k in range(iv))
        for iu in range(nu):
            ph = 2 * np.pi * iu / nu; x = np.cos(ph); y = np.sin(ph)
            cup = -0.25 * (1 - x * x) * np.sin(np.pi * v) * (y > 0)   # 앞면 가운데를 오목하게
            P.append(ctr + sd * (w * x) + f2 * (t * y + cup))
            inner = (y > 0.2) * np.clip(1.4 - abs(x) * 1.9, 0, 1) * np.clip((v - 0.1) * 6, 0, 1) * np.clip((0.95 - v) * 8, 0, 1)
            U.append(grad(inner))
    tip = len(P); P.append(ctr + ax * 0.15); U.append(grad(0)); bot = len(P); P.append(base - up * 0.3); U.append(grad(0))
    for iv in range(nv):
        for iu in range(nu):
            a0, a1, b0, b1 = iv * nu + iu, iv * nu + (iu + 1) % nu, (iv + 1) * nu + iu, (iv + 1) * nu + (iu + 1) % nu
            T += [[a0, a1, b0], [a1, b1, b0]]
    for iu in range(nu): T += [[nv * nu + iu, nv * nu + (iu + 1) % nu, tip], [iu, bot, (iu + 1) % nu]]
    add(P, U, T)
    # 장식 (한쪽 귀 밑): 금색 방울, 흰 방울, 초록 잎 두 장
    if side == 1:
        def sphere(cen, r, uvp, n=10):
            P, U, T = [], [], []
            for i in range(n + 1):
                for k in range(n):
                    th_, ph = np.pi * i / n, 2 * np.pi * k / n; P.append(cen + r * np.array([np.sin(th_) * np.cos(ph), np.cos(th_), np.sin(th_) * np.sin(ph)])); U.append(uvp)
            for i in range(n):
                for k in range(n):
                    a0, a1, b0, b1 = i * n + k, i * n + (k + 1) % n, (i + 1) * n + k, (i + 1) * n + (k + 1) % n
                    T += [[a0, b0, a1], [a1, b0, b1]]
            add(P, U, T)
        sphere(base + fw * 0.9 + sd * 1.2 + up * 0.2, 0.75, uvpt(32, 24)); sphere(base + fw * 0.8 - sd * 0.9 + up * 0.5, 0.55, uvpt(32, 56))
        for s2, tilt in ((1, 35), (-1, -35)):
            ld = rot(fw, np.radians(tilt)) @ (-up); lc = base + fw * 0.7 + ld * 1.6 + sd * 0.2 * s2
            P, U, T = [], [], []
            for i in range(9):
                v = i / 8; wl = 0.55 * np.sin(np.pi * v) * (1 + 0.25 * np.sin(6 * np.pi * v))
                p0 = lc + ld * (v - 0.5) * 3.0; sl = np.cross(ld, fw)
                P += [p0 - sl * wl, p0 + sl * wl, p0 + fw * 0.08]; U += [uvpt(32, 40)] * 3
            for i in range(8):
                a, b2 = 3 * i, 3 * (i + 1); T += [[a, b2, a + 2], [b2, b2 + 2, a + 2], [a + 1, a + 2, b2 + 1], [b2 + 1, a + 2, b2 + 2], [a, a + 1, b2], [a + 1, b2 + 1, b2]]
            add(P, U, T)
AP = np.concatenate(V); AU = np.concatenate(UVs); AI = np.concatenate([x.reshape(-1) for x in I])
# 법선
fn = np.cross(AP[AI.reshape(-1, 3)[:, 1]] - AP[AI.reshape(-1, 3)[:, 0]], AP[AI.reshape(-1, 3)[:, 2]] - AP[AI.reshape(-1, 3)[:, 0]]); AN = np.zeros_like(AP)
for k in range(3): np.add.at(AN, AI.reshape(-1, 3)[:, k], fn)
AN /= np.maximum(np.linalg.norm(AN, axis=1, keepdims=True), 1e-9)
n0 = len(pos)
pos = np.concatenate([pos, AP]); nrm = np.concatenate([nrm, AN]); uv = np.concatenate([uv, AU])
sw = np.concatenate([sw, np.tile([1, 0, 0, 0], (len(AP), 1)).astype(np.float32)]); si = np.concatenate([si, np.tile([HI, HI, HI, HI], (len(AP), 1)).astype(np.uint16)])
ind = np.concatenate([ind, AI + n0])
parts = [('pos', pos.astype(np.float32)), ('nrm', nrm.astype(np.float32)), ('uv', uv.astype(np.float32)), ('sw', sw.astype(np.float32)), ('si', si.astype(np.uint16)), ('ind', ind.astype(np.uint32))]
lay = {}; out = b''
for k, a in parts:
    bb = a.tobytes(); lay[k] = [len(out), len(bb)]; out += bb; out += b'\0' * ((-len(out)) % 4)
j['layout'] = lay; j['count'] = len(pos); j['tris'] = len(ind) // 3; j['acc'] = 'bunny ears headband'
open(f'{R_}/body.bin', 'wb').write(out); json.dump(j, open(f'{R_}/body.json', 'w'))
print('bunny: verts', len(AP), 'tris', len(AI) // 3, 'tex block', (x0, y0), 'band top', round(float(c[1] + Rof(0)), 1))
