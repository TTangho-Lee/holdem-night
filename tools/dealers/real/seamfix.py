# 얼굴 앞판(사진 모양)과 목·턱 아래 사이 단차를 매끈하게: 입 아래~목 띠의 접힌 점들만 골라 Taubin 다듬기 (귀·머리 껍데기·입·코는 그대로)
import json, numpy as np, sys
rd = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else rd
j = json.load(open(rd + '/body.json')); buf = bytearray(open(rd + '/body.bin', 'rb').read())
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(bytes(buf[o:o + nb]), dt).reshape(-1, w)
P = at('pos', np.float32, 3).astype(float); N0 = at('nrm', np.float32, 3).astype(float); I = at('ind', np.uint32, 3)[:26756].astype(int)
key = np.round(P * 1e3).astype(np.int64); _, wid, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
T = inv[I]; W = P[wid].copy(); nW = len(W)
used = np.zeros(nW, bool); used[T.ravel()] = True
nb = [set() for _ in range(nW)]
for a, b, c in T: nb[a] |= {b, c}; nb[b] |= {a, c}; nb[c] |= {a, b}
nb = [np.array(sorted(s), int) for s in nb]
def fnorm(V):
    f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); return f / np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-12)
fn = fnorm(W); cr = np.zeros(nW); E = {}
for f, (a, b, c) in enumerate(T):
    for u, v in ((a, b), (b, c), (c, a)): E.setdefault((min(u, v), max(u, v)), []).append(f)
for (u, v), fs in E.items():
    if len(fs) == 2:
        g = np.degrees(np.arccos(np.clip(fn[fs[0]] @ fn[fs[1]], -1, 1))); cr[u] = max(cr[u], g); cr[v] = max(cr[v], g)
# 얼굴 기준점
head = used & (W[:, 1] > W[used, 1].max() - 28)
nt = np.argmax(np.where(head & (np.abs(W[:, 0]) < 1.5), W[:, 2], -1e9)); nose = W[nt]
mouth = nose + np.array([0, -3.4, -1.2])
eyeY = nose[1] + 3.0
# 띠: 눈 아래 ~ 쇄골 위, 입·코 둘레 빼고, 귀 바퀴(옆으로 튀어나온 곳) 빼고
y = W[:, 1]; band = used & (y < nose[1] - float(__import__("os").environ.get("YTOP", "4.0"))) & (y > nose[1] - 16)
band &= np.linalg.norm((W - mouth) * [1, 1.3, 1], axis=1) > 3.2
band &= ~((np.abs(W[:, 0]) < 2.4) & (y > nose[1] - 1.8) & (W[:, 2] > nose[2] - 3.5))
seed = band & (cr > float(sys.argv[3]) if len(sys.argv) > 3 else band & (cr > 22))
sel = seed.copy()
for _ in range(3):  # 3고리 넓힘
    s2 = sel.copy()
    for v in np.nonzero(sel)[0]: s2[nb[v]] = True
    sel = s2 & band
wgt = np.zeros(nW); wgt[sel] = 1.0
for _ in range(2):  # 가장자리 부드럽게
    wgt = np.array([max(wgt[v], 0.5 * wgt[nb[v]].max()) if len(nb[v]) else wgt[v] for v in range(nW)]) * band
idx = np.nonzero(wgt > 0)[0]
print('nose', np.round(nose, 1), 'seed', int(seed.sum()), 'smooth', len(idx))
V = W.copy()
for it in range(40):
    for lam in (0.5, -0.53):
        L = np.array([V[nb[v]].mean(0) - V[v] for v in idx])
        V[idx] += (lam * wgt[idx])[:, None] * L
d = np.linalg.norm(V - W, axis=1); print('moved max %.2f mean %.2f cm' % (d.max(), d[idx].mean()))
# 법선: 움직인 곳 둘레만 새로 (나머지는 원래 법선 유지)
fn2 = fnorm(V); vn = np.zeros_like(V)
for k in range(3): np.add.at(vn, T[:, k], np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]))
vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
chg = d > 1e-4
for _ in range(2):
    c2 = chg.copy()
    for v in np.nonzero(chg)[0]: c2[nb[v]] = True
    chg = c2
Pn = V[inv]; Nn = N0.copy(); m = chg[inv]; Nn[m] = vn[inv][m]
Pn[len(inv):] = P[len(inv):] if len(inv) < len(P) else Pn[len(inv):]
o, nbts = j['layout']['pos']; buf[o:o + nbts] = Pn.astype(np.float32).tobytes()
o, nbts = j['layout']['nrm']; buf[o:o + nbts] = Nn.astype(np.float32).tobytes()
import os; os.makedirs(out, exist_ok=True)
open(out + '/body.bin', 'wb').write(buf)
if out != rd: json.dump(j, open(out + '/body.json', 'w'))
