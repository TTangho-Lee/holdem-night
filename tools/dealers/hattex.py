# Hats: a photo projected onto a small cone smears the brim and forehead over the crown, so the hat texture is
# rebuilt from clean cloth patches of that same photo projection, laid out by rows (brim / crown / pompom).
# usage: python3 tools/hattex.py <n>   (reads out/<n>/hat_color_proj.jpg or hat_color.jpg, writes out/<n>/hat_color.jpg)
import sys, os, json, math, cv2, numpy as np
n = sys.argv[1]; out = f'/home/user/dz/out/{n}'
src = f'{out}/hat_color_proj.jpg'  # written by project.py
T = cv2.imread(src).astype(np.float32); S = 512
rings = json.load(open(f'/home/user/dz/in/{n}/shape.json'))['hat']
vs = [0.0]
for a, b in zip(rings, rings[1:]): vs.append(vs[-1] + math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.7))
row = lambda i: int(round(vs[i] / vs[-1] * S))
def tile(p, h, w=S):
    p = cv2.resize(p, (p.shape[1], h)) if p.shape[0] != h else p
    reps = []
    while sum(r.shape[1] for r in reps) < w: reps.append(p if len(reps) % 2 == 0 else p[:, ::-1])
    return np.hstack(reps)[:, :w]
rng = np.random.default_rng(int(n))
def edge(a, b, y, soft=10):
    # ragged fur edge between band a (above) and band b (below) around row y
    jag = (cv2.GaussianBlur(rng.normal(0, 1, (1, S)).astype(np.float32), (0, 0), 6)[0] * 26)
    yy = np.arange(S)[:, None]
    return np.clip((yy - (y + jag[None, :])) / soft + 0.5, 0, 1)[..., None]
if n == '1':  # santa: white fur brim, red crown, white pompom
    red = T[10:330, 4:66]; white = T[110:240, 150:350]
    R = tile(red, S); Wf = tile(white, S)
    m1 = edge(Wf, R, row(2)); m2 = edge(R, Wf, row(7) + 6, 6)
    img = Wf * (1 - m1) + R * m1; img = img * (1 - m2) + Wf * m2
else:  # beret: one felt colour, a little darker toward the band at the bottom
    felt = T[150:330, 20:150]; img = tile(felt, S)
    band = edge(None, None, row(1), 4); img = img * (0.82 + 0.18 * band)
img = cv2.GaussianBlur(img, (3, 3), 0)
cv2.imwrite(f'{out}/hat_color.jpg', np.clip(img, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
print('hat', n, 'rows', [row(i) for i in range(len(rings))])
