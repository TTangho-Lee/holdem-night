"""가닥 머리카락: 두피 면에 뿌리를 뿌리고 빗은 방향으로 가닥 판을 눕힘. 결과: 점·면 + 가닥 그림
  원래 Rocketbox 판은 머리에서 수직으로 선 얇은 띠라 가까이서 검은 판·조각으로 보였음"""
import numpy as np, cv2, math
import cairocffi as cairo
from scipy.spatial import cKDTree
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
class Surf:   # 면을 촘촘한 점으로 바꿔 가장 가까운 자리·법선을 부드럽게 구함
    def __init__(s, P, N, f, dens=9., seed=1):
        r = np.random.default_rng(seed); A = np.linalg.norm(np.cross(P[f[:, 1]] - P[f[:, 0]], P[f[:, 2]] - P[f[:, 0]]), axis=1) / 2; n = np.maximum(1, r.poisson(A * dens)); t = np.repeat(np.arange(len(f)), n); u, v = r.random(len(t)), r.random(len(t)); k = u + v > 1; u[k], v[k] = 1 - u[k], 1 - v[k]; b = np.stack([1 - u - v, u, v], 1)
        s.t, s.b = t, b; s.P = (P[f[t]] * b[..., None]).sum(1); s.N = nz((N[f[t]] * b[..., None]).sum(1)); s.k = cKDTree(s.P)
    def __call__(s, p, k=10):
        d, i = s.k.query(p, k=k); w = 1 / (d + .15) ** 2; w /= w.sum(1, keepdims=True); n = nz((s.N[i] * w[..., None]).sum(1)); q = (s.P[i] * w[..., None]).sum(1); h = ((p - q) * n).sum(1); return q, n, h
def cards(M, uvmask, st, J, seed=3, lod=0):
    """M: Mesh, uvmask: 머리카락 지도(0~1), st: 모양. 반환 P,N,uv,W뼈=Head,strand(방향, 깊이 옮김/4cm),ao,f"""
    r = np.random.default_rng(seed); f = M.f[M.m == 1]; c = M.P[f].mean(1); uc = M.U[f].mean(1); H = uvmask.shape[0]; mk = uvmask[np.clip(((1 - uc[:, 1]) * H).astype(int), 0, H - 1), np.clip((uc[:, 0] * H).astype(int), 0, H - 1)]
    sel = (mk > .5) & st['where'](c, uc, J); sf = f[sel]; S = Surf(M.P, M.N, sf, 14); A = Surf(M.P, M.N, M.f[(M.m == 1) & (M.P[M.f].mean(1)[:, 1] > c[:, 1].min() - 30)], 9)
    n = int(st['n'] * (.82 if lod == 0 else st.get('lo', .45))); seg = st.get('seg', 5) if lod == 0 else min(3, st.get('seg', 5)); wmul = 1.08 if lod == 0 else 1.45
    # 뿌리: 고르게 (먼저 많이 뽑아 가까운 것 버리기)
    cand = r.permutation(len(S.P)); area = len(S.P) / 14.; rad = math.sqrt(area / n) * .78; keep = []; grid = {}
    for i in cand:
        q = S.P[i]; key = tuple((q // rad).astype(int)); ok = True
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for g in (-1, 0, 1):
                    for j in grid.get((key[0] + a, key[1] + b, key[2] + g), ()):
                        if ((S.P[j] - q) ** 2).sum() < rad * rad: ok = False
        if ok: keep.append(i); grid.setdefault(key, []).append(i)
        if len(keep) >= n: break
    root, rn = S.P[keep], S.N[keep]; m = len(root); L = np.ones(m) * st['len'](root) * r.uniform(1 - st.get('lenv', .25), 1 + st.get('lenv', .25), m); wd = st['w'] * wmul * r.uniform(.75, 1.25, m); lay = r.random(m)   # lay: 겹(0 안쪽 ~ 1 바깥)
    p = root - rn * .12; path = [p]; nrm = [rn]; hts = [np.zeros(m)]; ds = (L / seg)[:, None]; ph = r.uniform(0, 2 * np.pi, m); jit = nz(r.normal(size=(m, 3)))
    lift = st['lift'] * (.35 + .9 * lay)
    for i in range(seg):
        s = (i + 1) / seg; q, nn, h = A(p); fl = st['flow'](p, nn, s); fl = fl + st.get('jit', .25) * jit; fl = fl - nn * (fl * nn).sum(1, keepdims=True); fl = nz(fl)
        side = np.cross(nn, fl); cu = st.get('curl', 0); w = np.sin(ph + s * st.get('freq', 4.)) * cu; t = nz(fl + side * w[:, None] + nn * st.get('stand', 0) * (1 - .5 * s)); g = st.get('grav', 0) * s; t = nz(t + np.array([0, -1., 0]) * g)
        p = p + t * ds; q, nn, h = A(p); hw = lift * (np.sin(min(1, s * 1.5) * np.pi / 2)) + .06 if not st.get('stand') else np.maximum(h, .05); free = st.get('free', 0) * s
        hn = np.where(h < hw, hw, h * free + hw * (1 - free)); p = p + nn * (hn - h)[:, None]; path.append(p); nrm.append(nn); hts.append(np.maximum(hn, h))
    P = np.stack(path, 1); NN = np.stack(nrm, 1)
    if 'avoid' in st: ok = ~st['avoid'](P[:, 1:].reshape(-1, 3), J).reshape(m, -1).any(1); P, NN, lay, wd, hts, m = P[ok], NN[ok], lay[ok], wd[ok], [h[ok] for h in hts], int(ok.sum())   # 귀를 덮는 가닥은 뺌
    T = np.gradient(P, axis=1); T = nz(T); side = nz(np.cross(NN, T)); roll = r.normal(0, st.get('roll', .25), m)[:, None, None]; side = nz(side * np.cos(roll) + NN * np.sin(roll))
    sg = np.linspace(0, 1, seg + 1); taper = np.interp(sg, [0, .2, .7, 1], [.75, 1, .95, .7])[None, :, None]; hwd = (wd / 2)[:, None, None] * taper
    a, b = P - side * hwd, P + side * hwd; V = np.stack([a, b], 2).reshape(m, -1, 3); NV = np.repeat(NN, 2, 1).reshape(m, -1, 3); TV = np.repeat(T, 2, 1).reshape(m, -1, 3)
    # 법선: 머리통 법선 + 양옆으로 살짝 벌어지게 (납작한 판이 둥근 가닥 다발로 보이게)
    sd = np.stack([-side, side], 2).reshape(m, -1, 3); NV = nz(NV + .35 * sd)
    col = r.integers(0, st.get('cols', 8), m); flip = r.random(m) < .5; u0 = np.where(flip, col + 1., col)[:, None] / 8; u1 = np.where(flip, col, col + 1.)[:, None] / 8; vt = np.repeat(1 - sg[None], m, 0)
    UV = np.stack([np.stack([np.repeat(u0, seg + 1, 1), vt], 2), np.stack([np.repeat(u1, seg + 1, 1), vt], 2)], 2).reshape(m, -1, 2)
    sh = (.72 + .28 * lay)[:, None] * np.interp(sg, [0, .3, 1], [.76, .95, 1.])[None]; sh = sh * r.uniform(.94, 1.04, m)[:, None]; AO = np.clip(np.repeat(sh, 2, 1), 0, 1); RT = np.repeat(np.clip((np.stack(hts, 1) - (.15 + .3 * lay)[:, None]) / 4., -1, 1), 2, 1)   # 깊이를 '두피 + 겹 번호' 자리로 옮길 거리: 판끼리 뚫고 들어가 찢어져 보이지 않게
    k = np.arange(seg) * 2; F = np.concatenate([np.stack([k, k + 1, k + 2], 1), np.stack([k + 1, k + 3, k + 2], 1)]); F = (F[None] + (np.arange(m) * (seg + 1) * 2)[:, None, None]).reshape(-1, 3)
    # 안쪽 겹부터 그리도록 순서
    o = np.argsort(lay); F = F.reshape(m, -1, 3)[o].reshape(-1, 3)
    return dict(P=V.reshape(-1, 3), N=NV.reshape(-1, 3), U=UV.reshape(-1, 2), T=TV.reshape(-1, 3), rt=RT.reshape(-1), ao=AO.reshape(-1), f=F, n=m)
def atlas(lo, hi, W=1024, H=1024, seed=5, wave=0., wavef=3., strands=64, tipk=.45, thick=1.5, spread=.16, grp=.34):
    """가닥 다발 8칸. lo/hi: 어두운·밝은 머리색. 색은 가장자리까지 채워 두고 투명도만 가닥 모양"""
    r = np.random.default_rng(seed); ss = 2; cw = W // 8; rgb = np.zeros((H, W, 3), np.float32); al = np.zeros((H, W), np.float32); lo, hi = np.array(lo, float), np.array(hi, float)
    for c in range(8):
        sf = cairo.ImageSurface(cairo.FORMAT_ARGB32, cw * ss, H * ss // 2); x = cairo.Context(sf); x.scale(ss, ss / 2); base = (lo + hi) / 2; f1, f2, p1, p2 = r.uniform(9, 14), r.uniform(20, 30), r.uniform(0, 6), r.uniform(0, 6); x.set_line_cap(cairo.LINE_CAP_ROUND)
        for i in range(strands + c * 3):
            z = i / strands; off = r.normal(0, .23); off = np.clip(off, -.44, .44); x0 = .5 + off; conv = r.uniform(.25, 1.0) * tipk; x1 = .5 + off * (1 - conv) + r.normal(0, .05); ln = np.clip(r.normal(.93, .1), .45, 1.) if abs(off) < .3 else r.uniform(.4, .95); a, f_, p_ = wave * r.uniform(.6, 1.2), wavef * r.uniform(.8, 1.2), r.normal(0, .5); r0 = .26 * r.random() ** 1.6; t = r0 + np.linspace(0, 1, 26) * (ln - r0); xs = x0 + (x1 - x0) * t ** 1.3 + a * np.sin(p_ + t * f_ * 2 * np.pi) * np.minimum(1, t * 3); xs = np.clip(xs, .03, .97)
            k = np.clip(r.normal(.36 + .2 * z + grp * np.sin(x0 * f1 + p1) * np.sin(x0 * f2 + p2), spread), 0, 1.25); q = lo + (hi - lo) * k; q = np.clip(q, 0, 255) / 255; g = 0
            for j in range(25): x.set_source_rgba(q[2], q[1], q[0], 1); x.set_line_width(max(.35, thick * r.uniform(.9, 1.1) * (1 - .75 * (t[j] / ln) ** 2.2) * (1 + .5 * (i < strands * .35)))); x.move_to(xs[j] * cw, t[j] * H + 1); x.line_to(xs[j + 1] * cw, t[j + 1] * H + 1); x.stroke()
        a = np.frombuffer(sf.get_data(), np.uint8).reshape(H * ss // 2, cw * ss, 4).astype(np.float32); a = cv2.resize(a, (cw, H), interpolation=cv2.INTER_AREA); A = a[..., 3] / 255; C = a[..., :3]
        # 투명한 곳 색 채우기
        acc, ws = C.copy(), A.copy(); fin = C.copy(); fw = A.copy()
        for s in (1.5, 3, 6, 12, 40): y = cv2.GaussianBlur(ws, (0, 0), s); z = cv2.GaussianBlur(acc, (0, 0), s); g = np.clip(y * 20, 0, 1) * (1 - np.clip(fw, 0, 1)); fin += z / np.maximum(y, 1e-5)[..., None] * g[..., None]; fw += g
        fin += base * np.clip(1 - fw, 0, 1)[..., None]; rgb[:, c * cw:(c + 1) * cw] = fin; al[:, c * cw:(c + 1) * cw] = A
    al[:, ::cw] = 0; al[:, cw - 1::cw] = 0; al[-3:] = 0
    return np.dstack([np.clip(rgb, 0, 255), al * 255]).astype(np.uint8)
