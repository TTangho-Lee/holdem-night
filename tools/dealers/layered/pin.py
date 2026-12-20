# 비녀: 쪽머리(acc_bun) 가운데를 가로지르는 가는 막대, 색은 뒤 사진 장식 칸(5)
# python3 pin.py <n> → d<n>/acc_pin.npz, tex_acc_pin.png    설정 d<n>/acc.json {"pin": {"len": 18, "r": 0.35, "dy": 0.5}}
import sys, json, numpy as np, cv2
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
cfg = {'len': 18.0, 'r': 0.32, 'dy': 0.8}
try: cfg.update(json.load(open(f'{D}/acc.json')).get('pin', {}))
except FileNotFoundError: pass
B = np.load(f'{D}/acc_bun.npz')['P']; c = B.mean(0); c[1] += cfg['dy']; c[2] = B[:, 2].min() + (c[2] - B[:, 2].min()) * 0.6
img = cv2.imread(f'{IN}/back.png'); cl = cv2.imread(f'{IN}/back_cls.png', 0)
pix = img[cl == 5]; col = np.median(pix, 0) if len(pix) > 30 else np.array([150, 180, 200])
print('비녀 색 BGR', col)
NA = 12; A = np.linspace(0, 2 * np.pi, NA + 1); xs = np.linspace(-cfg['len'] / 2, cfg['len'] / 2, 12)
r = cfg['r'] * np.ones(len(xs)); r[[0, -1]] *= 1.8; r[[1, -2]] *= 1.4
P = np.array([[[x, c[1] + rr * np.sin(a), c[2] + rr * np.cos(a)] for a in A] for x, rr in zip(xs, r)])
nr, nc = P.shape[:2]; idx = np.arange(nr * nc).reshape(nr, nc)
a, b, cc, d = idx[:-1, :-1], idx[:-1, 1:], idx[1:, :-1], idx[1:, 1:]
I = np.concatenate([np.stack([a, cc, b], -1).reshape(-1, 3), np.stack([b, cc, d], -1).reshape(-1, 3)])
uu, vv = np.meshgrid(np.linspace(0.05, 0.95, nc), np.linspace(0.05, 0.95, nr))
tex = np.full((64, 64, 3), col, np.uint8); tex[:, :8] = np.clip(col * 1.25, 0, 255)
cv2.imwrite(f'{D}/tex_acc_pin.png', tex)
np.savez(f'{D}/acc_pin.npz', P=P.reshape(-1, 3), I=I, UV=np.stack([uu, vv], -1).reshape(-1, 2))
