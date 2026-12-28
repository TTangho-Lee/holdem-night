"""플레이어 아바타 굽기: Rocketbox(MIT) 원본 → client/avatars/<이름>/ 의 가벼운 전용 파일
  python3 bake.py <이름…|all> [mesh] [tex] [strands]      (없으면 mesh·tex. strands 는 머리카락 그림만)
  hi.bin  PC 화질 높음: 얼굴·손·어깨 윤곽을 둥글게 나눈 몸      lo.bin  휴대폰·화질 낮음: 원래 면 수
  그림: head·body·hair(.webp = PC, _m = 휴대폰, _s = 화질 낮음), head_n·body_n (노멀, PC만), head_k·body_k (R 윤기, G 머리카락|피부, B 눈|윗옷)"""
import sys, os, json, glob, struct, numpy as np, cv2
from PIL import Image
import trimesh
from geo import load, RAW
import hair as HR
SRC = os.environ.get('RB', '/tmp/rocketbox/Assets/Avatars/Adults'); DST = os.environ.get('DST', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../client/avatars'))
NAMES = ['Male_Adult_02', 'Female_Adult_01', 'Male_Adult_04', 'Female_Adult_04', 'Male_Adult_06', 'Female_Adult_12', 'Male_Adult_09', 'Female_Adult_15', 'Male_Adult_12', 'Male_Adult_16']
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

class Mesh:   # 점마다 위치·법선·uv·뼈 가중치(전체 뼈 배열), 삼각형 f, 재질 m
    def __init__(s, P, N, U, W, f, m): s.P, s.N, s.U, s.W, s.f, s.m = P, N, U, W, f, m
def weld(d):
    W = np.zeros((len(d['P']), len(d['bones']))); np.add.at(W, (np.arange(len(W))[:, None], d['S']), d['W'])
    m3 = np.repeat(d['mat'], 3); key = np.hstack([np.round(d['P'], 3), np.round(d['N'], 2), np.round(d['U'], 5), m3[:, None]])
    _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); f = inv.reshape(-1, 3); ok = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])
    return Mesh(d['P'][i], d['N'][i], d['U'][i], W[i], f[ok], d['mat'][ok])
def posweld(P): _, inv = np.unique(np.round(P, 3), axis=0, return_inverse=True); return inv.ravel()
def split(M, want, alpha=.7, loop=None):
    """want(a,b,mid)->bool 인 모서리만 반으로 나눔 (모서리 단위라 틈이 없음). 새 점은 두 끝의 부드러운 법선을 따라 둥글게 올림 (Phong tessellation)"""
    g = posweld(M.P); ng = g.max() + 1; Ng = np.zeros((ng, 3)); np.add.at(Ng, g, 0 * M.N)
    # 위치가 같은 점들의 법선 평균 (면 넓이 가중)
    fn = np.cross(M.P[M.f[:, 1]] - M.P[M.f[:, 0]], M.P[M.f[:, 2]] - M.P[M.f[:, 0]])
    for k in range(3): np.add.at(Ng, g[M.f[:, k]], fn)
    Ng = nz(Ng); Pg = np.zeros((ng, 3)); Pg[g] = M.P
    E = np.vstack([M.f[:, [0, 1]], M.f[:, [1, 2]], M.f[:, [2, 0]]]); G = np.sort(g[E], axis=1); ug, ginv = np.unique(G, axis=0, return_inverse=True); ginv = ginv.ravel()
    a, b = Pg[ug[:, 0]], Pg[ug[:, 1]]; na, nb = Ng[ug[:, 0]], Ng[ug[:, 1]]; mid = (a + b) / 2; sel = want(a, b, mid)
    pa = mid - na * ((mid - a) * na).sum(1, keepdims=True); pb = mid - nb * ((mid - b) * nb).sum(1, keepdims=True); flat = np.clip(((na * nb).sum(1, keepdims=True) - .2) / .4, 0, 1)
    newp = mid + alpha * flat * ((pa + pb) / 2 - mid)
    # 열린 가장자리(한 면에만 붙은 모서리)는 옷 끝이라 접선 평면이 맞지 않음 → 가장자리끼리만 이어서 둥글게
    cnt = np.bincount(ginv, minlength=len(ug)); be_ = np.where(cnt == 1)[0]; nbr = {}
    for e in be_: [nbr.setdefault(ug[e, i], []).append(ug[e, 1 - i]) for i in (0, 1)]
    for e in be_:   # 옷단·소매 끝의 열린 가장자리: 앞뒤 점까지 넷을 지나는 부드러운 곡선 (각진 옷단 펴기)
        i, j = ug[e]; o = []
        for x, y in ((i, j), (j, i)): q = [z for z in nbr[x] if z != y]; o.append(Pg[q[0]] if len(q) == 1 else None)
        newp[e] = mid[e]
        if o[0] is not None and o[1] is not None:
            c1, c2 = nz(Pg[i] - o[0]) @ nz(Pg[j] - Pg[i]), nz(o[1] - Pg[j]) @ nz(Pg[j] - Pg[i])
            if min(c1, c2) > .5: newp[e] = mid[e] + (mid[e] - (o[0] + o[1]) / 2) * .1
    if loop is not None:   # 손: 각진 손끝·마디를 둥글게 (Loop 나누기). loop(점) = 0~1 로 손목 쪽은 원래대로
        opp = np.concatenate([M.f[:, 2], M.f[:, 0], M.f[:, 1]]); so = np.zeros((len(ug), 3)); np.add.at(so, ginv, Pg[g[opp]]); lp = np.where((cnt == 2)[:, None], (a + b) * .375 + so * .125, mid); w = loop(mid)[:, None]; newp = newp * (1 - w) + lp * w
        nb_ = np.zeros((ng, 3)); dg = np.zeros(ng); [np.add.at(nb_, ug[:, i], Pg[ug[:, 1 - i]]) for i in (0, 1)]; [np.add.at(dg, ug[:, i], 1) for i in (0, 1)]; be = np.zeros(ng, bool); be[ug[cnt != 2].ravel()] = 1; beta = np.where(dg > 0, (5 / 8 - (3 / 8 + .25 * np.cos(2 * np.pi / np.maximum(dg, 3))) ** 2) / np.maximum(dg, 1), 0)
        vp = Pg * (1 - dg * beta)[:, None] + nb_ * beta[:, None]; w = (loop(Pg) * ~be)[:, None]; Pg2 = Pg * (1 - w) + vp * w; M = Mesh(Pg2[g], M.N, M.U, M.W, M.f, M.m)
    es = np.sort(E, axis=1); ue, einv = np.unique(es, axis=0, return_inverse=True); einv = einv.ravel(); ge = np.zeros(len(ue), int); ge[einv] = ginv; on = sel[ge]; nid = np.full(len(ue), -1); nid[on] = len(M.P) + np.arange(on.sum()); u = ue[on]
    P = np.vstack([M.P, newp[ge[on]]]); N = np.vstack([M.N, nz(M.N[u[:, 0]] + M.N[u[:, 1]])]); U = np.vstack([M.U, (M.U[u[:, 0]] + M.U[u[:, 1]]) / 2]); W = np.vstack([M.W, (M.W[u[:, 0]] + M.W[u[:, 1]]) / 2])
    nf = len(M.f); m = nid[einv].reshape(3, nf).T; F, MM = [], []
    for (x, y, z), (xy, yz, zx), mt in zip(M.f, m, M.m):
        k = (xy >= 0) + 2 * (yz >= 0) + 4 * (zx >= 0)
        t = {0: [(x, y, z)], 1: [(x, xy, z), (xy, y, z)], 2: [(x, y, yz), (x, yz, z)], 4: [(x, y, zx), (zx, y, z)], 3: [(xy, y, yz), (x, xy, yz), (x, yz, z)], 6: [(yz, z, zx), (x, y, yz), (x, yz, zx)], 5: [(x, xy, zx), (xy, y, z), (xy, z, zx)], 7: [(x, xy, zx), (xy, y, yz), (zx, yz, z), (xy, yz, zx)]}[k]
        F += t; MM += [mt] * len(t)
    return Mesh(P, N, U, W, np.array(F), np.array(MM))
def bone_w(M, B, names): return M.W[:, [B.index(n) for n in names if n in B]].sum(1)

def fix_hair(M, d, cfg):
    """머리카락 판: 판 자신의 법선(머리에 수직이라 그늘져 검은 띠로 보임) 대신 그 자리 머리통 법선을 따르게 함"""
    hv = np.unique(M.f[M.m == 2]);
    if not len(hv): return
    sk = np.unique(M.f[M.m == 1]); H = M.P[sk]; up = H[:, 1] > np.percentile(H[:, 1], 45); H = H[up]; c = (H.max(0) + H.min(0)) / 2; r = (H.max(0) - H.min(0)) / 2
    q = (M.P[hv] - c); n = nz(q / r ** 2); M.N[hv] = nz(n + .25 * M.N[hv] * np.sign((M.N[hv] * n).sum(1, keepdims=True)))

def ao(M, n=72, dist=14.):
    """점마다 주변 가림(턱 밑·옷깃 안·겨드랑이). 머리카락 판은 가리는 쪽에서 뺌"""
    f = M.f[M.m != 2]; tm = trimesh.Trimesh(M.P, f, process=False); ray = trimesh.ray.ray_pyembree.RayMeshIntersector(tm)
    g = np.arange(n) + .5; ph = np.arccos(1 - g / n); th = np.pi * (1 + 5 ** .5) * g; loc = np.stack([np.sin(ph) * np.cos(th), np.sin(ph) * np.sin(th), np.cos(ph)], 1)
    N = M.N; t = nz(np.cross(N, np.where(np.abs(N[:, [1]]) > .9, [[1., 0, 0]], [[0, 1., 0]]))); b = np.cross(N, t); acc = np.zeros(len(N)); ws = 0
    for l in loc:
        D = t * l[0] + b * l[1] + N * l[2]; O = M.P + N * .12 + D * .02; h, _, _ = np.zeros(len(N), bool), 0, 0
        ix = ray.intersects_first(O, D); hit = ix >= 0
        if hit.any():
            tri = M.P[f[ix[hit]]]; fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); den = (fn * D[hit]).sum(1); tt = ((tri[:, 0] - O[hit]) * fn).sum(1) / np.where(np.abs(den) < 1e-9, 1e-9, den); acc[hit] += l[2] * np.clip(1 - tt / dist, 0, 1) ** .7
        ws += l[2]
    a = 1 - acc / ws
    # 위치가 같은 점끼리 평균 (이음매가 안 보이게), 한 번 부드럽게
    g = posweld(M.P); s = np.bincount(g, a) / np.bincount(g); a = s[g]
    for _ in range(2):
        e = np.vstack([M.f[:, [0, 1]], M.f[:, [1, 2]], M.f[:, [2, 0]]]); x = np.bincount(g[e].ravel(), a[e[:, ::-1]].ravel(), minlength=len(s)); c = np.bincount(g[e].ravel(), minlength=len(s)); a = (.5 * a + .5 * (x / np.maximum(c, 1))[g]); s = np.bincount(g, a) / np.bincount(g); a = s[g]
    return a

def relax_normals(M):   # 나눈 뒤 매끈한 면의 법선을 다시 계산: 원래 법선이 거의 같은 쪽(부드러운 곳)만
    g = posweld(M.P); fn = np.cross(M.P[M.f[:, 1]] - M.P[M.f[:, 0]], M.P[M.f[:, 2]] - M.P[M.f[:, 0]]); A = np.zeros((g.max() + 1, 3))
    for k in range(3): np.add.at(A, g[M.f[:, k]], fn)
    A = nz(A)[g]; k = np.clip(((A * M.N).sum(1, keepdims=True) - .75) / .15, 0, 1); hv = np.zeros(len(M.P), bool); hv[M.f[M.m == 2].ravel()] = 1; k[hv] = 0
    M.N = nz(M.N * (1 - k) + A * k)

def smile(d, cfg):
    """기본 표정: 얼굴 뼈의 쉬는 자리만 조금 옮김 (입꼬리·볼을 살짝 올리고 눈썹 사이 힘을 뺌) → 웹캠 표정은 이 얼굴 위에 더해짐. 단위 cm, 머리 좌표(x 왼쪽, y 위, z 앞)"""
    k = d['smile'] = cfg.get('smile', .32); br = cfg.get('brow', .1); N = d['rig']['nodes']; R = []
    def rot(q): x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    for x in N: r = rot(x['q']); R.append(R[x['parent']] @ r if x['parent'] >= 0 else r)
    mv = {}
    for S, sx in (('L', 1), ('R', -1)):
        mv[S + 'MouthCorner'] = (sx * .85 * k, .78 * k, -.42 * k); mv[S + 'MouthBottom'] = (sx * .3 * k, .18 * k, 0); mv[S + 'Cheek'] = (sx * .1 * k, .5 * k, .22 * k); mv[S + 'Caninus'] = (sx * .2 * k, .22 * k, 0); mv[S + 'EyeBlinkBottom'] = (0, .14 * k, 0); mv[S + 'InnerEyebrow'] = (sx * .1 * br, 1.2 * br, 0); mv[S + 'OuterEyebrow'] = (0, .5 * br, 0); mv[S + 'EyeBlinkTop'] = (0, -cfg.get('lid', .02), 0)
    mv['MMiddleEyebrow'] = (0, .9 * br, 0); out = {}
    for x in N:
        m = mv.get(x['name'].replace('Bip01_', ''))
        if m: out[x['name']] = (np.array(x['p']) + R[x['parent']].T @ np.array(m)).tolist()
    return out
def write(M, d, a, path, rest):
    """머리말(JSON) + 버퍼. 위치 int16(축마다 같은 배율), 법선 int8, uv uint16, 가중치 uint8"""
    order = np.argsort(M.m, kind='stable'); f = M.f[order]; m = M.m[order]; used, inv = np.unique(f, return_inverse=True); f = inv.reshape(-1, 3)
    # 정점 캐시: 처음 쓰이는 순서대로
    _, first = np.unique(f.ravel(), return_index=True); rk = np.empty(len(used), int); rk[np.argsort(first)] = np.arange(len(used)); perm = np.argsort(rk); f = rk[f]; v = used[perm]
    P, N, U, W = M.P[v], M.N[v], M.U[v], M.W[v]; X = getattr(M, 'X', None); c = (P.max(0) + P.min(0)) / 2; s = np.abs(P - c).max() / 32767 * 1.0001; si = np.argsort(-W, axis=1)[:, :4]; sw = np.take_along_axis(W, si, 1); sw /= sw.sum(1, keepdims=True); w8 = np.floor(sw * 255 + .5).astype(int); w8[:, 0] += 255 - w8.sum(1); si[w8 == 0] = 0
    ub = int(len(v) < 65536); assert ub; u = np.clip(U, 0, 1)
    B = {'pos': np.hstack([np.round((P - c) / s), np.zeros((len(v), 1))]).astype('<i2'), 'nrm': np.hstack([np.round(N * 127), np.round(np.clip(a[v], 0, 1) * 127)[:, None]]).astype('i1'), 'uv': np.round(u * 65535).astype('<u2'), 'si': si.astype('u1'), 'sw': w8.astype('u1'), 'ind': f.astype('<u2').ravel()}
    if X is not None: B['str'] = np.round(X[v] * 127).astype('i1')
    off = 0; lay = {}; blob = b''
    for k, x in B.items(): x = np.ascontiguousarray(x); y = x.tobytes(); y += b'\0' * (-len(y) % 4); lay[k] = [off, x.size]; blob += y; off += len(y)
    mm = d['mesh']; inv = np.array(mm['inv'], '<f4').ravel().tobytes(); lay['inv'] = [off, len(inv) // 4]; blob += inv
    groups = [[int(np.argmax(m == k)) * 3, int((m == k).sum()) * 3, k] for k in range(3) if (m == k).any()]
    nodes = [dict(n=x['name'], b=int(x['bone']), u=x['parent'], p=rest.get(x['name'], x['p']), q=x['q'], s=x['s']) for x in d['rig']['nodes'] if x['type'] != 'SkinnedMesh']; keep = [i for i, x in enumerate(d['rig']['nodes']) if x['type'] != 'SkinnedMesh']; mp = {o: i for i, o in enumerate(keep)}
    for x in nodes: x['u'] = mp.get(x['u'], -1); x['p'] = [round(y, 5) for y in x['p']]; x['q'] = [round(y, 6) for y in x['q']]; x['s'] = [round(y, 5) for y in x['s']]
    h = json.dumps(dict(v=1, c=c.round(5).tolist(), s=float(s) * 32767, layout=lay, groups=groups, smile=d.get('smile', 0), ref=json.load(open(f"{RAW}/{d['name']}/col.json")), nodes=nodes, bones=[mp[i] for i in mm['bones']], verts=len(v)), separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 8) % 4)
    open(path, 'wb').write(b'HNAV' + struct.pack('<I', len(h)) + h + blob); print('  ', os.path.basename(path), len(v), '점', len(f), '면', {k: g[1] // 3 for k, g in zip('body head hair'.split(), groups)}, os.path.getsize(path) // 1024, 'KB')

def add_hair(M, d, n, cfg, a, lod):
    """새 가닥 머리카락을 붙임. 원래 판은 cfg keep(가운데 점) 이 고른 것(속눈썹·귀걸이 등)만 남기고 uv 를 그림 오른쪽 반으로 옮김"""
    if 'hair' not in cfg: return M, a
    keep = cfg.get('keep'); old = M.m == 2; kp = keep(M.P[M.f].mean(1), d) if keep else np.zeros(len(M.f), bool); sel = ~old | kp; M.f, M.m = M.f[sel], M.m[sel]; U = M.U.copy()
    if kp.any(): v = np.unique(M.f[M.m == 2]); U[v, 0] = .5 + .5 * U[v, 0]
    K = np.array(Image.open(f'{DST}/{n}/head_k.webp'))[..., 1] / 255.; X = [np.zeros((len(M.P), 4))]; P, N, W, F, m, A = [M.P], [M.N], [M.W], [M.f], [M.m], [a]; UU = [U]
    from scipy.spatial import cKDTree; hv = np.unique(M.f[M.m == 1]); kt = cKDTree(M.P[hv])
    for i, s in enumerate(cfg['hair'] if isinstance(cfg['hair'], list) else [cfg['hair']]):
        h = HR.cards(M, K, s, d['J'], 3 + i, lod); o = sum(len(p) for p in P); u = h['U'].copy()
        if kp.any() : u[:, 0] *= .5
        P.append(h['P']); N.append(h['N']); UU.append(u); w = M.W[hv[kt.query(h['P'], k=3)[1]]].mean(1); W.append(w / w.sum(1, keepdims=True)); F.append(h['f'] + o); m.append(np.full(len(h['f']), 2)); A.append(h['ao']); X.append(np.hstack([h['T'], h['rt'][:, None]])); print('    가닥 판', h['n'], '면', len(h['f']))
    R = Mesh(np.vstack(P), np.vstack(N), np.vstack(UU), np.vstack(W), np.vstack(F), np.concatenate(m)); R.X = np.vstack(X); return R, np.concatenate(A)
# 손톱 자리 (2048 그림의 왼손: 가운데 x·y, 손끝 방향, 반길이·반너비). 남자끼리, 여자끼리 그림 배치가 같음. 오른손은 좌우로 뒤집은 자리
NAILS = {'M': [(1618, 1882, (-.75, .66), 11, 9.5), (1636.7, 1967.5, (-.5, .87), 10, 8), (1712.7, 2009.5, (-.22, .97), 10.5, 8.5), (1777, 1998, (.02, 1), 10, 8.8), (1829.7, 1961.5, (.25, .97), 9.5, 7.2)],
         'F': [(1872.5, 468, (.72, .7), 12.5, 10), (1950.3, 220.3, (1, -.02), 9, 6.3), (1995.5, 265.7, (1, -.03), 10.5, 6.8), (2017.5, 323.7, (1, 0), 12.5, 8), (1986.5, 411.5, (.93, .36), 11.5, 8)]}
def hands(im, gloss, sex, skinw, tgt):
    """손: 마디·힘줄 결을 또렷하게 하고 손톱을 그림 (원본은 손톱이 거의 살색이라 게임에서 안 보임). im: 2048 색, gloss: 1024 윤기"""
    x = im.astype(np.float32); y0, y1 = (1600, 2048) if sex == 'M' else (0, 560); r = x[y0:y1]; w = cv2.resize(skinw, (2048, 2048))[y0:y1, :, None]; r += .4 * (r - cv2.GaussianBlur(r, (0, 0), 7)) * w; yy, xx = np.mgrid[y0:y1, 0:2048].astype(np.float32); G = cv2.resize(gloss, (2048, 2048))[y0:y1]; t = np.array(tgt, np.float32)
    nail = np.clip(t * [1.05, 1.0, .98] + [16, 6, 8], 0, 250); edge = np.clip(t * .7 + np.array([238, 220, 206]) * .42, 0, 248)
    for cx, cy, (ax, ay), L, W in NAILS[sex]:
        for mir in (0, 1):
            X = (2047 - xx if mir else xx) - cx; Y = yy - cy; l = np.hypot(ax, ay); u = (X * ax + Y * ay) / l / L; v = (-X * ay + Y * ax) / l / W; n = np.where(u < 0, np.hypot(u, v), (np.abs(u) ** 3 + np.abs(v) ** 3) ** (1 / 3)); px = 1 / min(L, W)
            ring = np.clip(1 - np.abs(n - 1.06) / (1.9 * px), 0, 1) * np.where(u > .75, .35, 1); body = np.clip((1. - n) / (1.2 * px) + .5, 0, 1); tip = body * np.clip((u - .62) / .16, 0, 1); lun = body * np.clip((-.52 - u) / .2, 0, 1) * .3; sh = 1 - .1 * v ** 2
            r *= (1 - .27 * ring)[..., None]; r[:] = r * (1 - .72 * body[..., None]) + nail * sh[..., None] * .72 * body[..., None]; k = np.maximum(tip * .7, lun)[..., None]; r[:] = r * (1 - k) + edge * k; G[:] = np.maximum(G * (1 - body), 235 * body)
    x[y0:y1] = r; g2 = cv2.resize(gloss, (2048, 2048)); g2[y0:y1] = G; return np.clip(x, 0, 255).astype(np.uint8), cv2.resize(g2, gloss.shape[::-1], interpolation=cv2.INTER_AREA)
def mesh(n, cfg):
    d = load(n); d['name'] = n; B = d['bones']; d['J'] = {b: np.linalg.inv(np.array(i).reshape(4, 4).T)[:3, 3] for b, i in zip(B, d['mesh']['inv'])}; M = weld(d); fix_hair(M, d, cfg); out = f'{DST}/{n}'
    # 가벼운 몸: 원래 면 그대로, 내 화면에 늘 보이는 손만 한 번 둥글게
    from scipy.spatial import cKDTree as KT; hb0 = [B.index(b) for b in B if 'Finger' in b or b.endswith('_Hand')]; hw0 = np.clip((M.W[:, hb0].sum(1) - .6) / .35, 0, 1); kt0 = KT(M.P); lw0 = lambda p: hw0[kt0.query(p)[1]]
    Lo = Mesh(M.P.copy(), M.N.copy(), M.U, M.W, M.f, M.m); hr = Lo.m == 2; hf, hm = Lo.f[hr], Lo.m[hr]; Lo.f, Lo.m = Lo.f[~hr], Lo.m[~hr]; Lo = split(Lo, lambda a, b, m: (lw0(m) > .9) & (np.linalg.norm(a - b, axis=1) > 1.25), loop=lw0); Lo.f = np.vstack([Lo.f, hf]); Lo.m = np.r_[Lo.m, hm]; relax_normals(Lo)
    write(*(lambda R, a: (R, d, a))(*add_hair(Lo, d, n, cfg, ao(Lo), 1)), out + '/lo.bin', smile(d, cfg))
    J = {b: np.linalg.inv(np.array(i).reshape(4, 4).T)[:3, 3] for b, i in zip(B, d['mesh']['inv'])}; hy = J['Head'][1]; hz = J['LEye'][2]
    hand = [np.vstack([J[f'{S}_Hand'], J[f'{S}_Finger2']]) for S in 'LR']; top = J['L_UpperArm'][1]
    # 윗옷 밑단처럼 눈에 띄는 열린 가장자리 근처는 조금 더 나눔
    gq = posweld(M.P); fb = M.f[M.m == 0]; ee = np.sort(gq[np.vstack([fb[:, [0, 1]], fb[:, [1, 2]], fb[:, [2, 0]]])], axis=1); uq, cq = np.unique(ee, axis=0, return_counts=True); pq = np.zeros((gq.max() + 1, 3)); pq[gq] = M.P; bp = pq[np.unique(uq[cq == 1])]
    from scipy.spatial import cKDTree as KD; bk = KD(bp); hem = lambda m: bk.query(m)[0] < 2.6
    def want(level):
        def w(a, b, m):
            L = np.linalg.norm(a - b, axis=1); dh = np.min([np.linalg.norm(m - (h[0] + (h[1] - h[0]) * 1.1), axis=1) for h in hand], axis=0); isH = dh < 13; face = (m[:, 1] > hy - 1) & (m[:, 2] > hz - 11); head = m[:, 1] > hy - 8
            r = np.full(len(L), 99.); r[m[:, 1] > top - 22] = 5.4; r[(m[:, 1] > top - 45)] = np.minimum(r[(m[:, 1] > top - 45)], 9.); r[head] = 3.4; r[face] = 1.75; r[isH] = .86
            arm = (np.abs(m[:, 0]) > abs(J['L_UpperArm'][0]) - 2) & ~isH; r[arm] = np.minimum(r[arm], 5.); r[m[:, 1] < top - 60] = 8; r[(m[:, 1] < top - 40) & (m[:, 1] > top - 62) & hem(m)] = 3.2
            return L > r * (1 if level == 0 else 1.15)
        return w
    H = Mesh(M.P.copy(), M.N.copy(), M.U, M.W, M.f, M.m); hair = H.m == 2; hf, hm = H.f[hair], H.m[hair]; H.f, H.m = H.f[~hair], H.m[~hair]
    hb = [B.index(b) for b in B if 'Finger' in b or b.endswith('_Hand')]; from scipy.spatial import cKDTree
    kt = cKDTree(H.P); hw = np.clip((H.W[:, hb].sum(1) - .6) / .35, 0, 1) * np.array([cfg.get('handloop', 1.)]); lw = lambda p: hw[kt.query(p)[1]]
    for k in range(2): H = split(H, want(k), loop=lw)
    # 나누며 조금 가늘어진 손가락을 되돌림
    h2 = H.W[:, hb].sum(1); fn = np.cross(H.P[H.f[:, 1]] - H.P[H.f[:, 0]], H.P[H.f[:, 2]] - H.P[H.f[:, 0]]); g = posweld(H.P); A = np.zeros((g.max() + 1, 3)); [np.add.at(A, g[H.f[:, k]], fn) for k in range(3)]; k = .035 * np.clip((h2 - .6) / .35, 0, 1)
    if 'arm' not in cfg.get('bare', ''):   # 긴소매: 소매 속 손목은 안쪽으로 당겨 천을 뚫고 나오지 않게
        t = np.max([((H.P - J[f'{S}_Hand']) @ (J[f'{S}_Finger2'] - J[f'{S}_Hand'])) / ((J[f'{S}_Finger2'] - J[f'{S}_Hand']) ** 2).sum() - 99 * (H.P[:, 0] * (1 if S == 'L' else -1) < 0) for S in 'LR'], axis=0); skn = np.zeros(len(H.P), bool); skn[np.unique(H.f[np.isin(H.f, np.where(h2 > .5)[0]).all(1)])] = 1
        km = cv2.resize(np.array(Image.open(f'{out}/body_k.webp'))[..., 1], (1024, 1024)); uvp = np.clip((np.stack([H.U[:, 0], 1 - H.U[:, 1]], 1) * 1023).astype(int), 0, 1023); isk = km[uvp[:, 1], uvp[:, 0]] > 120
        k = np.where(isk & skn & (t < .3), .035 - .13 * np.clip((.3 - t) / .3, 0, 1), k * isk)
    H.P = H.P + nz(A)[g] * k[:, None]
    H.f = np.vstack([H.f, hf]); H.m = np.r_[H.m, hm]; relax_normals(H); H, a = add_hair(H, d, n, cfg, ao(H), 0); write(H, d, a, out + '/hi.bin', smile(d, cfg))

def tex(n, cfg):
    d = load(n); out = f'{DST}/{n}'; T = lambda k: [f for f in glob.glob(f'{SRC}/{n}/Textures/*_{k}.tga')][0]; rd = lambda k: np.array(Image.open(T(k)))
    hc, bc, hn, bn, hs, bs = [rd(k)[..., :3] for k in ('head_color', 'body_color', 'head_normal', 'body_normal', 'head_specular', 'body_specular')]
    U = d['U'].reshape(-1, 3, 2); P = d['P'].reshape(-1, 3, 3); S = d['S'].reshape(-1, 3, 4); W = d['W'].reshape(-1, 3, 4); B = np.array(d['bones']); dom = B[np.take_along_axis(S, W.argmax(2)[..., None], 2)[..., 0]]
    R = 1024
    def ras(sel, grow=3): im = np.zeros((R, R), np.uint8); [cv2.fillConvexPoly(im, np.round(t * [R * 16, 0] + [0, 0] + (1 - t[:, ::-1]) * [0, R * 16]).astype(int)[:, :] if 0 else np.round(np.stack([t[:, 0], 1 - t[:, 1]], 1) * R * 16).astype(np.int32), 255, cv2.LINE_AA, 4) for t in U[sel]]; return cv2.dilate(im, np.ones((grow, grow), np.uint8)) if grow else im
    H = d['mat'] == 1; Bd = d['mat'] == 0; J = {b: np.linalg.inv(np.array(i).reshape(4, 4).T)[:3, 3] for b, i in zip(d['bones'], d['mesh']['inv'])}
    eye = ras(H & np.isin(dom, ['LEye', 'REye']).all(1), 5)
    small = lambda im: cv2.resize(im, (R, R), interpolation=cv2.INTER_AREA)
    # ── 머리: 머리카락인 곳 (머리색·살색 사이에서 어느 쪽에 가까운지 + 자리)
    c = cv2.GaussianBlur(small(hc), (0, 0), 1.2).astype(np.float32); face = c[300:500, 400:624].reshape(-1, 3); sk = np.median(face, 0)
    ps = P.mean(1); ey, ez = J['LEye'][1], J['LEye'][2]; sc = ras(H & (((ps[:, 1] > ey + 3.2) | ((ps[:, 2] < ez - 5.5) & (ps[:, 1] > ey - 9)))), 9); px = c[(sc > 0)]; lum = px @ [.299, .587, .114]
    hr = np.median(px[lum < np.percentile(lum, 55)], 0) if cfg.get('blond') is None else np.median(px[(np.abs(px - sk).sum(1) > 40)], 0)
    ax = sk - hr; t = 1 - np.clip(((c - hr) @ ax) / (ax @ ax), 0, 1); hair = np.clip((t - .35) / .35, 0, 1) * (cv2.GaussianBlur(sc, (0, 0), 4) / 255.)
    deep = ras(H & ((ps[:, 1] > ey + cfg.get('deep', 8.5)) | ((ps[:, 2] < ez - 12) & (ps[:, 1] > ey - 5)) | (ps[:, 2] < J['Neck'][2] - 9)) & ~np.isin(dom, ['LEye', 'REye']).any(1), 3); hair = np.maximum(hair, cv2.GaussianBlur(deep, (0, 0), 5) / 255. * np.clip((t + .35) / .3, 0, 1))
    ear = cv2.GaussianBlur(ras(H & EAR(ps, J), 5), (0, 0), 1.5) / 255.
    if cfg.get('blond') or cfg.get('hue'):   # 금발처럼 밝기가 살과 비슷한 머리: 색조(노란 머리, 붉은 살)로도 가름. 캐릭터 만들기에서 검게 바꿀 때 노란 얼룩이 남지 않게
        Lb = cv2.cvtColor(cv2.GaussianBlur(small(hc), (0, 0), 2.5).astype(np.float32) / 255, cv2.COLOR_RGB2LAB); an = np.degrees(np.arctan2(Lb[..., 2], Lb[..., 1])); a0, a1 = np.median(an[300:500, 400:624]), np.median(an[hair > .9])
        q = cv2.GaussianBlur((an - a0) / (a1 - a0), (0, 0), 3 if cfg.get('blond') else 7); hu = np.clip((q - .42) / .25, 0, 1) * (1 if cfg.get('blond') else np.clip((t - .4) / .3, 0, 1)); hair = np.maximum(hair, hu * cv2.GaussianBlur(sc, (0, 0), 4) / 255.); ear = ear * (1 - hu)
        so = cv2.GaussianBlur(cv2.morphologyEx((hair > .75).astype(np.uint8) * 255, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))), (0, 0), 1.5) / 255.; hair = np.maximum(hair, so * (1 - ear) * (sc > 0))
    if not cfg.get('blond'):   # 어두운 머리: 귀 자리에 걸친 구레나룻·귀 위 머리는 바깥 머리카락과 이어진 것만 살림 (귓속 그늘은 이어지지 않음)
        tm = ras(H & (np.abs(ps[:, 0]) > 4.8) & (ps[:, 1] > ey - 2.5) & (ps[:, 1] < ey + 5) & (ps[:, 2] < ez + .5), 5) > 0; tm |= ear > .02   # 관자놀이까지
        _, lb_, stt, _ = cv2.connectedComponentsWithStats((((t > .62) & tm) | ((hair > .6) & (ear < .5))).astype(np.uint8), connectivity=4); big = np.where(stt[:, 4] > 6000)[0]
        kp = cv2.morphologyEx((np.isin(lb_, big[big > 0]) & tm).astype(np.uint8) * 255, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)); kp = cv2.GaussianBlur(cv2.morphologyEx(kp, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)), (0, 0), 1.5) / 255.; ear = ear * (1 - kp); hair = np.maximum(hair, kp * np.clip((t - .35) / .3, 0, 1))
    hair = hair * (1 - ear)   # 귀 안쪽 그늘을 머리카락으로 보지 않게
    brow = np.zeros((R, R), np.float32); brow[228:280, 415:609] = 1; hair = np.maximum(hair, np.clip((t - .3) / .4, 0, 1) * cv2.GaussianBlur(brow, (0, 0), 3) * (small(eye) < 9))
    # ── 몸: 피부(손·팔·다리)와 윗옷
    bcs = small(bc); b = cv2.GaussianBlur(bcs, (0, 0), 1.).astype(np.float32); hd = np.char.find(dom.astype(str), 'Finger') >= 0; isHand = ras(Bd & hd.all(1) & (d['N'].reshape(-1, 3, 3).mean(1)[:, 1] > .25), 0) > 0; ref = np.median(b[isHand], 0)   # 손등 (손바닥은 더 밝아 뺌)
    s_ = b.sum(2) + 1; sa = ref.sum() + 1; l = s_ / sa; dd = np.hypot(b[..., 0] / s_ - ref[0] / sa, b[..., 1] / s_ - ref[1] / sa); like = np.clip((.045 - dd) / .02, 0, 1) * (l > .35) * (l < 1.6)
    hz_ = ras(Bd & (hd | (np.char.find(dom.astype(str), 'Hand') >= 0)).any(1), 5) > 0; bare = cfg.get('bare', ''); reg = hz_.astype(np.float32)
    if 'arm' in bare: reg = np.maximum(reg, ras(Bd & ((np.char.find(dom.astype(str), 'orearm') >= 0) | (np.char.find(dom.astype(str), 'UpperArm') >= 0)).any(1), 5) / 255.)
    if 'leg' in bare: reg = np.maximum(reg, ras(Bd & ((np.char.find(dom.astype(str), 'Calf') >= 0) | (np.char.find(dom.astype(str), 'Thigh') >= 0)).any(1), 5) / 255.)
    if 'chest' in bare: reg = np.maximum(reg, ras(Bd & (np.char.find(dom.astype(str), 'Spine') >= 0).any(1) & (ps[:, 1] > J['Neck'][1] - 24) & (ps[:, 2] > 0), 5) / 255.)
    if 'chest' in bare: g = ras(Bd & (np.char.find(dom.astype(str), 'Spine') >= 0).any(1), 5) > 0; like = np.where(g, like * np.clip((l - .62) / .08, 0, 1), like)   # 갈색 가죽·어두운 안감을 살로 잘못 보지 않게
    if 'arm' in bare: g = ras(Bd & (np.char.find(dom.astype(str), 'UpperArm') >= 0).any(1), 5) > 0; like = np.where(g, like * np.clip((l - .5) / .08, 0, 1), like)
    for part, bnm in (('leg', 'Calf'), ('arm', 'orearm')):   # 맨팔·맨다리: 그늘·홍조까지 살로 (그 자리 색의 가운데 값 기준으로 넉넉하게)
        if part in bare: g = ras(Bd & (np.char.find(dom.astype(str), bnm) >= 0).any(1), 5) > 0; core = g & (like > .5); q = np.median(b[core], 0) if core.sum() > 500 else ref; qs = q.sum() + 1; d2 = np.hypot(b[..., 0] / s_ - q[0] / qs, b[..., 1] / s_ - q[1] / qs); like = np.where(g, np.clip((.075 - d2) / .03, 0, 1) * (s_ / qs > .4) * (s_ / qs < 1.7), like)
    skin = cv2.morphologyEx((like * reg * 255).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)); skin = cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)); skin = np.maximum(skin, (ras(Bd & (hd | (np.char.find(dom.astype(str), 'Hand') >= 0)).all(1), 3) > 0) * (dd < .04) * 255).astype(np.uint8)
    skin = np.maximum(skin, (ras(Bd & hd.all(1), 3) > 0) * 255).astype(np.uint8); ct, _ = cv2.findContours((skin > 100).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); fill = np.zeros_like(skin); cv2.drawContours(fill, ct, -1, 255, -1); skin = np.maximum(skin, (fill > 0) * (hz_ > 0) * 255).astype(np.uint8)   # 손바닥처럼 색이 옅은 안쪽 메우기; skin = cv2.GaussianBlur(skin, (0, 0), 1)
    tb = np.array([[any(k in x for k in ('Spine', 'Clavicle', 'UpperArm', 'orearm', 'Hand', 'Neck')) for x in t] for t in dom]); topm = cv2.GaussianBlur(ras(Bd & tb.all(1), 5), (0, 0), 1) * (1 - skin / 255.)
    def save(im, name, sizes, q): [Image.fromarray(im if im.shape[0] == z else cv2.resize(im, (int(im.shape[1] * z / im.shape[0]), z), interpolation=cv2.INTER_AREA)).save(f'{out}/{name}{s}.webp', quality=q, method=6) for s, z in sizes]
    st = target(sk, cfg); gh = grade(hc, (1 - hair) * (1 - eye / 255.), sk, st); lb = lab(st)
    # 몸의 살: 손·팔·다리·가슴마다 원본 사진의 색이 달라서 자리마다 따로 얼굴 살색에 맞춤. 가슴은 맞닿는 목(머리 그림)의 색에
    gb = bc; ghs = small(gh).astype(np.float32); sm = skin / 255.; rest = sm.copy(); L0 = unlab([lb[0] - 1.5, lb[1] * cfg.get('handa', 1.), lb[2]])
    for part, bnm in (('chest', 'Spine'), ('arm', 'orearm'), ('arm', 'UpperArm'), ('leg', 'Calf'), ('leg', 'Thigh')):
        if part not in bare: continue
        g = cv2.GaussianBlur(ras(Bd & (np.char.find(dom.astype(str), bnm) >= 0).all(1), 9), (0, 0), 9) / 255. * rest; core = (g > .8)
        if core.sum() < 300: continue
        q = np.median(b[core], 0); t = L0; q = q * max(1, .88 * ref.sum() / q.sum())   # 소매 그늘처럼 원래 어두운 곳을 억지로 밝히지 않게
        if part == 'chest': v = P[H & (ps[:, 1] < J['Neck'][1] - 5) & (ps[:, 2] > J['Neck'][2] + 3)].reshape(-1, 3); vu = U[H & (ps[:, 1] < J['Neck'][1] - 5) & (ps[:, 2] > J['Neck'][2] + 3)].reshape(-1, 2); t = np.median(ghs[np.clip(((1 - vu[:, 1]) * R).astype(int), 0, R - 1), np.clip((vu[:, 0] * R).astype(int), 0, R - 1)], 0) if len(v) else L0
        gb = grade(gb, g, q, t); rest = np.clip(rest - g, 0, 1); print('    ', part, bnm, q.astype(int), '→', np.array(t).astype(int))
    gb = grade(gb, rest, ref, L0); tp = small(gb)[topm > 200]; inf = {'skin': st.round().astype(int).tolist(), 'hair': hr.round().astype(int).tolist(), 'top': (np.median(tp, 0) if len(tp) else np.array([90, 90, 90])).astype(int).tolist()}
    gl = lambda s: np.clip(cv2.cvtColor(small(s), cv2.COLOR_RGB2GRAY).astype(np.float32) * 2.2, 0, 255)
    full = lambda sel: cv2.erode(cv2.resize(ras(sel, 0), (2048, 2048), interpolation=cv2.INTER_LINEAR), np.ones((3, 3), np.uint8)) > 200
    gh, gb = bleed(gh, full(H)), bleed(gb, full(Bd))
    gb, gbs = hands(gb, gl(bs), n[0], skin / 255., L0)
    save(gh, 'head', [('', 2048), ('_m', 1024), ('_s', 512)], 84); save(gb, 'body', [('', 2048), ('_m', 1024), ('_s', 512)], 82)
    save(hn, 'head_n', [('', 1024)], 88); save(bn, 'body_n', [('', 1536)], 78)
    K = lambda a, b_, c_: np.clip(np.stack([a, b_, c_], 2), 0, 255).astype(np.uint8)
    save(K(gl(hs), hair * 255, eye), 'head_k', [('', 1024), ('_m', 512)], 82); save(K(gbs, skin, topm), 'body_k', [('', 1024), ('_m', 512)], 82)
    o = [f for f in glob.glob(f'{SRC}/{n}/Textures/*_opacity_color.tga')]
    if 'atlas' in cfg: strands(n, cfg)
    elif o: hairtex(np.array(Image.open(o[0])), out, save)
    json.dump(inf, open(f'{RAW}/{n}/col.json', 'w')); sz = {os.path.basename(f): os.path.getsize(f) // 1024 for f in sorted(glob.glob(out + '/*.webp'))}; print('  ', inf, sz, sum(sz.values()), 'KB')
def lab(c): return cv2.cvtColor((np.array(c, np.float32).reshape(1, 1, 3) / 255), cv2.COLOR_RGB2LAB)[0, 0]
def unlab(c): return np.clip(cv2.cvtColor(np.array(c, np.float32).reshape(1, 1, 3), cv2.COLOR_LAB2RGB)[0, 0] * 255, 0, 255)
L_ = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4); S_ = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)
SKIN = (1.065, 1., .86)   # 살색 보정 (Lab 밝기·붉은기·노란기 배율): 원본 사진이 누런 조명이라 딜러 옆에서 떠 보임
def target(c, cfg): a = lab(c); k = cfg.get('skin', SKIN); return unlab([min(92, a[0] * k[0]), a[1] * k[1], a[2] * k[2]])
def grade(im, w, ref, tgt):   # w(0~1) 인 곳의 색을 ref → tgt 만큼 곱함 (선형)
    g = L_(np.array(tgt) / 255.) / np.maximum(L_(np.array(ref) / 255.), 1e-4); w = cv2.resize(w.astype(np.float32), im.shape[1::-1])[..., None]; x = L_(im.astype(np.float32) / 255); x = x * (1 + (g - 1) * w); hi = x > .8; x = np.where(hi, .8 + (1 - np.exp(-(x - .8) * 3)) * .2, x); return np.clip(S_(x) * 255 + .5, 0, 255).astype(np.uint8)
mixc = lambda a, k: tuple(np.array(a['lo']) * (1 - k) + np.array(a['hi']) * k)
def strands(n, cfg):   # 가닥 그림만 (hair*.webp)
    out = f'{DST}/{n}'; o = glob.glob(f'{SRC}/{n}/Textures/*_opacity_color.tga')
    for sfx, z, q, kw in (('', 1024, 82, {}), ('_m', 512, 82, dict(strands=40, thick=2.2)), ('_s', 256, 80, dict(strands=26, thick=3.4, lo=mixc(cfg['atlas'], .4), hi=mixc(cfg['atlas'], .7)))):
        t = HR.atlas(**{**cfg['atlas'], **kw})
        if 'keep' in cfg: k = np.array(Image.open(o[0])); k = pad(k); t = np.hstack([t, cv2.resize(k, (1024, 1024), interpolation=cv2.INTER_AREA)])
        Image.fromarray(t if z == 1024 else cv2.resize(t, (t.shape[1] * z // 1024, z), interpolation=cv2.INTER_AREA)).save(f'{out}/hair{sfx}.webp', quality=q, method=6)
def bleed(im, mask):   # 그림 조각 바깥(안 쓰는 검은 자리)을 가까운 색으로 채움: 손톱 끝·이음매에 검은 점이 비치지 않게
    w = (mask > 0).astype(np.float32); x = im.astype(np.float32); acc = x * w[..., None]; fin = acc.copy(); fw = w.copy()
    for s in (1.5, 4, 12, 40): y = cv2.GaussianBlur(w, (0, 0), s); g = np.clip(y * 40, 0, 1) * (1 - np.clip(fw, 0, 1)); fin += cv2.GaussianBlur(acc, (0, 0), s) / np.maximum(y, 1e-5)[..., None] * g[..., None]; fw += g
    fin += x[w > 0].mean(0) * np.clip(1 - fw, 0, 1)[..., None]; return np.clip(fin, 0, 255).astype(np.uint8)
def pad(a):   # 투명한 곳까지 색을 번지게
    rgb = a[..., :3].astype(np.float32); al = a[..., 3].astype(np.float32) / 255; w = np.clip((al - .75) * 4, 0, 1); fin = rgb * w[..., None]; fw = w.copy(); acc = fin.copy()
    for s in (2, 4, 8, 16, 32, 64): x = cv2.GaussianBlur(acc, (0, 0), s); y = cv2.GaussianBlur(w, (0, 0), s); g = np.clip(y * 30, 0, 1) * (1 - np.clip(fw, 0, 1)); fin += x / np.maximum(y, 1e-5)[..., None] * g[..., None]; fw += g
    fin += np.median(rgb[w > .9], 0) * np.clip(1 - fw, 0, 1)[..., None]; return np.dstack([np.clip(fin, 0, 255), a[..., 3]]).astype(np.uint8)
def hairtex(a, out, save):   # 투명한 곳까지 머리색을 번지게 채워 가장자리에 빨강·초록 점이 안 비치게
    if a.shape[0] < a.shape[1]: a = np.vstack([a, np.zeros((a.shape[1] - a.shape[0],) + a.shape[1:], a.dtype)]) if 0 else a
    rgb = a[..., :3].astype(np.float32); al = a[..., 3].astype(np.float32) / 255; w = np.clip((al - .75) * 4, 0, 1); acc = rgb * w[..., None]; ws = w.copy(); fin = acc.copy(); fw = ws.copy()
    for s in (2, 4, 8, 16, 32, 64):
        x = cv2.GaussianBlur(acc, (0, 0), s); y = cv2.GaussianBlur(ws, (0, 0), s); k = (1 - np.clip(fw * 1.0, 0, 1)); g = np.clip(y * 30, 0, 1) * k; fin += x / np.maximum(y, 1e-5)[..., None] * g[..., None]; fw += g
    fin += np.median(rgb[w > .9], 0) * np.clip(1 - fw, 0, 1)[..., None]; o = np.dstack([np.clip(fin, 0, 255), a[..., 3]]).astype(np.uint8); save(o, 'hair', [('', 2048 if a.shape[0] >= 2048 else a.shape[0]), ('_m', 1024), ('_s', 512)], 80)
from people import CFG, EAR
if __name__ == '__main__':
    a = sys.argv[1:]; what = [x for x in a if x in ('mesh', 'tex', 'strands')] or ['tex', 'mesh']; who = [x for x in a if x not in ('mesh', 'tex', 'strands')]; who = NAMES if who == ['all'] else who
    for n in who: print(n); [dict(mesh=mesh, tex=tex, strands=strands)[w](n, CFG.get(n, {})) for w in what]
