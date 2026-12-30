"""구운 그림(make.py)을 게임이 받는 파일로 묶음:  python3 tools/room/pack.py <구운 폴더> <나갈 폴더(client/avatars/room)> [품질 82]
  room.webp(높음 2048×3072)·room_s.webp(낮음, 절반) 한 장에 벽 네 면 + 병·우승컵 + 천장, room.bin 은 단순한 입체와 네온 관
  밝기는 어두운 곳이 뭉개지지 않게 0.75 제곱으로 펴서 담음 → 게임(room.js)에서 되돌림"""
import sys, os, json, struct, cv2, numpy as np, math
IN, OUT, Q = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 82
W, H, ROW = 2048, 3072, 665; G = json.load(open(f'{IN}/geo.json')); u0, u1, v0, v1 = G['plane']; R, HC = 5.5, G['HC']; os.makedirs(OUT, exist_ok=True)
def rd(n): a = cv2.imread(f'{IN}/{n}.png', cv2.IMREAD_UNCHANGED); return a[..., :3].astype(np.float32) / (65535 if a.dtype == np.uint16 else 255)
fit = lambda a, w, h: cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA if a.shape[1] >= w else cv2.INTER_CUBIC)
A = np.zeros((H, W, 3), np.float32); names = ['front', 'left', 'right', 'back']; BOX = {}
for i, n in enumerate(names): A[i * ROW:(i + 1) * ROW] = fit(rd(n), W, ROW); BOX[n] = (0, i * ROW, W, ROW)
y = 4 * ROW; h = H - y; x = 0; PR = G['props']
for n, w in (('front', 1090), ('right', 330)):
    q = PR[n]; hh = min(h - 8, round(w * (q[3] - q[2]) / (q[1] - q[0]))); A[y + 4:y + 4 + hh, x + 2:x + 2 + w] = fit(rd(n + '_b'), w, hh); BOX[n + '_b'] = (x + 2, y + 4, w, hh); A[y:y + 4, x + 2:x + 2 + w] = A[y + 4, x + 2:x + 2 + w]; A[y + 4 + hh:min(H, y + 8 + hh), x + 2:x + 2 + w] = A[y + 3 + hh, x + 2:x + 2 + w]; x += w + 4
CW = W - x; c = np.transpose(rd('ceil'), (1, 0, 2)); A[y:, x:] = fit(c, CW, h); BOX['ceil'] = (x, y, CW, h)
E8 = (np.clip(A, 0, 1) ** .75 * 255 + np.random.RandomState(0).rand(H, W, 1)).clip(0, 255).astype(np.uint8)
cv2.imwrite(f'{OUT}/room.webp', E8, [cv2.IMWRITE_WEBP_QUALITY, Q]); cv2.imwrite(f'{OUT}/room_s.webp', cv2.resize(E8, (W // 2, H // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, Q - 2])
# ---------- 입체 ----------
def place(w, u, v, d): return {'front': (u, v, d - R), 'left': (d - R, v, -u), 'back': (-u, v, R - d), 'right': (R - d, v, u)}[w]
P, UV, I = [], [], [tuple(f) for f in G['I']]
for (u, v, d, s, t), (w, lay) in zip(G['V'], G['T']):
    P.append(place(w, u, v, d)); b = w + '_b'
    if lay == 'bottles' and b in BOX: a = PR[w]; X, Y, bw, bh = BOX[b]; fx, fy = (s - a[0]) / (a[1] - a[0]), (a[3] - t) / (a[3] - a[2])
    else: X, Y, bw, bh = BOX[w]; fx, fy = (s - u0) / (u1 - u0), (v1 - t) / (v1 - v0)
    UV.append(((X + min(max(fx, .0005), .9995) * bw) / W, (Y + min(max(fy, .001), .999) * bh) / H))
# 천장: 판 + 들보. 그림은 (0,1.3,0)에서 올려다본 것
X, Y, bw, bh = BOX['ceil']; PW = 12.0; D = HC - 1.3
def cuv(x, yb, z): k = D / (z - 1.3); return (X + (yb * k / PW + .5) * bw) / W, (Y + (x * k / PW + .5) * bh) / H   # 렌더: 180도 뒤집힌 카메라 → 오른쪽 +x, 아래 -y… 아래 확인 참고
def cadd(Q4, uvp=None):
    b = len(P)
    for q, r in zip(Q4, uvp or Q4): P.append((q[0], q[2], -q[1])); UV.append(cuv(*r))
    p = np.array([P[b + i] for i in range(4)]); return b, p
def cquad(Q4, out, uvp=None):
    b, p = cadd(Q4, uvp); n = np.cross(p[1] - p[0], p[2] - p[0]); f = [(b, b + 1, b + 2), (b, b + 2, b + 3)]; I.extend(f if n @ np.array(out) >= 0 else [q[::-1] for q in f])
xs = [-R] + [e for q in G['beams'] for e in (q - .09, q + .09)] + [R]; ys = np.linspace(-R, R, 5)
for a, b in zip(xs[::2], xs[1::2]):
    for c0, c1 in zip(ys, ys[1:]): cquad([(a, c0, HC), (b, c0, HC), (b, c1, HC), (a, c1, HC)], (0, -1, 0))
for q in G['beams']:
    for c0, c1 in zip(ys, ys[1:]):
        z = HC - .17; cquad([(q - .09, c0, z), (q + .09, c0, z), (q + .09, c1, z), (q - .09, c1, z)], (0, -1, 0))
        for s in (-1, 1): e = q + s * .09; seen = s * e < -.0; f = (lambda x, yy, zz: (x, yy, zz)) if seen else (lambda x, yy, zz: (x - s * .02, yy, z)); L = [(e, c0, z), (e, c1, z), (e, c1, HC), (e, c0, HC)]; cquad(L, (s, 0, 0), [f(*p) for p in L])
P, UV, I = np.array(P, np.float32), np.array(UV, np.float32), np.array(I, np.uint32).ravel(); assert len(P) < 65536
# ---------- 네온 관 ----------
GP, GC, GI = [], [], []; N = 5
for w, T, col, k, r in G['G']:
    for L in T:
        Q = [np.array(place(w, *p)) for p in L]; L = Q[:1]; [L.append(p) for i, p in enumerate(Q[1:]) if np.linalg.norm(p - L[-1]) > (.011 if i < len(Q) - 2 else .001)]; nrm = np.array(place(w, 0, 0, 1)) - np.array(place(w, 0, 0, 0)); b = len(GP)
        for i, p in enumerate(L):
            t = L[min(i + 1, len(L) - 1)] - L[max(i - 1, 0)]; t = t / np.linalg.norm(t); s = np.cross(nrm, t)
            for j in range(N): a = j / N * math.tau; GP.append(p + r * (math.cos(a) * nrm + math.sin(a) * s)); GC.append([*(int(255 * c) for c in col), int(255 * k)])
        for i in range(len(L) - 1):
            for j in range(N): q, e = b + i * N + j, b + i * N + (j + 1) % N; GI += [q, q + N, e, e, q + N, e + N]
GP, GC, GI = np.array(GP, np.float32), np.array(GC, np.uint8), np.array(GI, np.uint16)
f = np.cross(GP[GI[1]] - GP[GI[0]], GP[GI[2]] - GP[GI[0]]);  # 관 바깥이 보이게
if f @ (GP[GI[0]] + GP[GI[1]] + GP[GI[2]] - 3 * GP[:N].mean(0)) < 0: GI = GI.reshape(-1, 3)[:, ::-1].ravel()
buf = [np.round(P * 4000).astype(np.int16), np.round(UV * 65535).astype(np.uint16), I.astype(np.uint16), np.round(GP * 4000).astype(np.int16), GC, GI]; out, L = b'', []
for a in buf: b = a.tobytes(); L.append([len(out), a.size]); out += b + b'\0' * (-len(b) % 4)
hd = json.dumps(dict(L=L)).encode(); hd += b' ' * (-(len(hd) + 8) % 4); open(f'{OUT}/room.bin', 'wb').write(b'ROM1' + struct.pack('<I', len(hd)) + hd + out)
print('점', len(P), '삼각형', len(I) // 3, '네온', len(GI) // 3, {n: os.path.getsize(f'{OUT}/{n}') // 1024 for n in ('room.webp', 'room_s.webp', 'room.bin')})
