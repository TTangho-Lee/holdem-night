# 1번 빨간 토끼귀 머리띠 (산타 카리나): 빨간 벨벳 귀 + 금·흰 방울 + 초록 잎. 모양은 저장소 tools/dealers/real/acc_bunny.py 와 같고,
# 머리띠 높이는 이 몸의 머리 + 머리카락 겉면에 맞춤.  python3 bunny.py <n> → d<n>/acc_ears.npz, tex_acc_ears.png
import sys, os, numpy as np, cv2
sys.argv = sys.argv[:2]
exec(open('/home/user/ly/hairbase.py').read())
hv = Va[np.unique(T[(wh[T] > 0.5).all(1)])]
hp = np.load(f'{D}/hairshell.npz')['P'] if os.path.exists(f'{D}/hairshell.npz') else np.zeros((0, 3))
S = np.concatenate([hv, hp[hp[:, 1] > eye_y]])
zb = hc[2] + float(st.get('band_z', 0.0)); c = np.array([0, eye_y - 2.0, zb])
slab = S[np.abs(S[:, 2] - zb) < 1.5]
th = np.radians(np.arange(-100, 101, 2.0))
ang = np.arctan2(slab[:, 0] - c[0], slab[:, 1] - c[1]); rad = np.hypot(slab[:, 0] - c[0], slab[:, 1] - c[1])
Rt = np.array([rad[np.abs(ang - t) < np.radians(4)].max() if (np.abs(ang - t) < np.radians(4)).any() else 8.0 for t in th]) + 0.3
for _ in range(3): Rt[1:-1] = (Rt[:-2] + Rt[1:-1] * 2 + Rt[2:]) / 4
Rof = lambda t: np.interp(t, th, Rt)
V, UVs, I = [], [], []
def add(P, Uv, T_):
    o = sum(len(p) for p in V); V.append(np.asarray(P, np.float32)); UVs.append(np.asarray(Uv, np.float32)); I.append(np.asarray(T_, np.int64) + o)
TS = 64; x0 = y0 = 0
img = np.zeros((TS, TS, 3), np.float32)
RED, INNER, GOLD, GREEN, WHITE = (150, 14, 24), (232, 128, 140), (214, 170, 70), (30, 96, 46), (236, 232, 228)
for i in range(64): img[0:16, i] = np.array(RED) * (1 - i / 63) + np.array(INNER) * (i / 63)
img[16:32] = GOLD; img[32:48] = GREEN; img[48:64] = WHITE
rng_ = np.random.default_rng(1); img[0:16] = np.clip(img[0:16] + rng_.normal(0, 4, (16, 64, 1)), 0, 255)
cv2.imwrite(f'{D}/tex_acc_ears.png', img[..., ::-1].astype(np.uint8))
uvpt = lambda px, py: [(px + 0.5) / TS, 1 - (py + 0.5) / TS]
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
AP = np.concatenate(V); AU = np.concatenate(UVs); AI = np.concatenate([np.asarray(x).reshape(-1, 3) for x in I])
np.savez(f'{D}/acc_ears.npz', P=AP, I=AI, UV=AU)
print('토끼귀 점', len(AP), '삼각형', len(AI), '띠 꼭대기', round(float(c[1] + Rof(0)), 1))
