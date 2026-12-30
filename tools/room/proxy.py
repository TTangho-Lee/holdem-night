"""게임에 넣을 단순한 입체: 벽 그림을 찍은 카메라에서 본 대로 그림 좌표(uv)를 정함. 결과는 room.bin 하나 (make.py 가 씀)"""
import math, numpy as np
EYE = {'front': (0, 1.50, 6.5), 'back': (0, 1.50, 5.8), 'left': (0, 1.50, 6.4), 'right': (0, 1.50, 6.4)}  # 벽 좌표의 눈 자리 (u, v, d): 자리에 앉은 사람들의 가운데쯤
PLANE = (-5.7, 5.7, -.16, 3.54)   # 벽 그림이 덮는 넓이 (벽 면 위에서 u0 u1 v0 v1)
S = dict(wall=None, V=[], I=[], T=[], K=[], G=[], hi=True)   # T: 어느 그림(front..., bottles, ceil), K: 자세함(0 늘, 1 높음만)
PROPS = dict(front=(-2.1, 2.1, .88, 2.19), right=(.98, 2.42, 1.08, 2.33))   # 병·우승컵만 따로 찍은 그림이 덮는 넓이 (벽 면 위에서)
def uvw(u, v, d, wall): eu, ev, ed = EYE[wall]; k = ed / (ed - d); return eu + (u - eu) * k, ev + (v - ev) * k
def add(P, F, layer='wall', uvp=None):
    """P: (u,v,d) 점, F: 삼각형 (보이는 쪽이 반시계). uvp: 그림 자리를 다른 점에서 빌려 올 때"""
    b = len(S['V']); w = S['wall']
    for i, p in enumerate(P): S['V'].append((*p, *uvw(*(uvp[i] if uvp else p), w))); S['T'].append((w, layer))
    S['I'] += [tuple(b + i for i in f) for f in F]
def proxy_quad(u0, u1, v0, v1, d, nu=1, nv=1):
    P = [(u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv, d) for j in range(nv + 1) for i in range(nu + 1)]; n = nu + 1
    add(P, [t for j in range(nv) for i in range(nu) for a in [j * n + i] for t in ((a, a + 1, a + n + 1), (a, a + n + 1, a + n))])
def proxy_box(u0, u1, v0, v1, d0, d1, cell=.6):
    """벽에 붙은 상자: 앞면 + 눈에서 보이는 옆면. 눈에서 안 보이는 면은 앞 모서리 색을 씀"""
    eu, ev, _ = EYE[S['wall']]; nu, nv = max(1, math.ceil((u1 - u0) / cell)), max(1, math.ceil((v1 - v0) / cell)); proxy_quad(u0, u1, v0, v1, d1, nu, nv)
    e = min(.006, (u1 - u0) / 8, (v1 - v0) / 8)
    for A, B, out, seen in (((u0, v0), (u1, v0), (0, -1), ev < v0), ((u0, v1), (u1, v1), (0, 1), ev > v1), ((u0, v0), (u0, v1), (-1, 0), eu < u0), ((u1, v0), (u1, v1), (1, 0), eu > u1)):
        n = max(1, math.ceil(math.hypot(B[0] - A[0], B[1] - A[1]) / cell)); P, Q = [], []
        for i in range(n + 1):
            t = i / n; x, y = A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t; P += [(x, y, d1), (x, y, d0)]; Q += [(x, y, d1), (x, y, d0)] if seen else [(x - out[0] * e, y - out[1] * e, d1), (x - out[0] * e * 3, y - out[1] * e * 3, d1)]
        add(P, orient(P, [t for i in range(n) for t in ((2 * i, 2 * i + 1, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 2))], (*out, 0)), uvp=Q)
def orient(P, F, out):
    P = np.array(P, float); R = []
    for f in F: nrm = np.cross(P[f[1]] - P[f[0]], P[f[2]] - P[f[0]]); R.append(f if nrm @ np.array(out) >= 0 else f[::-1])
    return R
def proxy_lathe(prof, u, v, d, sq=0, flat=1., rot=0., n=None):
    n = n or 14; prof = [p for i, p in enumerate(prof) if not (i == 0 and p[0] == 0)]; P = []
    for r, h in prof:
        for i in range(n): a = (i + .5) / n * math.tau if n == 4 else i / n * math.tau; c, s = math.cos(a), math.sin(a); k = 1 + sq * ((abs(c) ** 6 + abs(s) ** 6) ** (-1 / 6) - 1) * (r > .02) if n > 4 else math.sqrt(2); x, y = r * k * c, r * k * s * flat; P.append((u + x * math.cos(rot) - y * math.sin(rot), v + h, d - (x * math.sin(rot) + y * math.cos(rot))))
    F = [t for j in range(len(prof) - 1) for i in range(n) for a, b in [(j * n + i, j * n + (i + 1) % n)] for t in ((a, b, b + n), (a, b + n, a + n))]
    A = np.array(P, float); G = []
    for f in F:
        nrm = np.cross(A[f[1]] - A[f[0]], A[f[2]] - A[f[0]]); c = A[list(f)].mean(0) - np.array((u, v, d)); j = f[0] // n; up = prof[min(j + 1, len(prof) - 1)][0] - prof[j][0]
        if np.abs(nrm).sum() < 1e-12: continue
        o = np.array((c[0], 0, c[2])) if abs(nrm[1]) < .98 * np.linalg.norm(nrm) else np.array((0, 1 if c[1] > .02 or prof[-1][1] > 0 else -1, 0)); G.append(f if nrm @ o >= 0 else f[::-1])
    add(P, G, 'bottles')
def glow_tube(T, col, k, r): S['G'].append((S['wall'], T, col, k, r))
