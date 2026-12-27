# MakeHuman 머리 모델(mhclo+obj, CC0)을 실사 딜러 몸에 씌워 real/hair.json·hair.bin 으로 만듦
# mhhair.py <real 폴더> <mhclo> <out 폴더> [SCALE_PUFF]
#  - mhclo 의 기준 점 3개(기본 메시 번호) 무게합 + 오프셋으로 머리 점 위치를 구함. 기본 메시 점 ↔ 실사 몸 점 대응(mhbody T·TT)이 있으면 실사 몸 위치로,
#    없으면(도우미 점) 가까운 대응 점들의 이동량을 거리 가중 평균해 옮김
#  - 뼈 가중치: 기준 점들의 실사 몸 가중치를 섞어 씀 (머리에 붙은 머리카락은 머리 뼈, 어깨까지 내려온 끝은 목·가슴 뼈를 일부 따라감)
import sys, os, json, numpy as np
from scipy.spatial import cKDTree
rd, clo, od = sys.argv[1:4]; os.makedirs(od, exist_ok=True)
BASE = '/home/claude/ext/mh/makehuman/makehuman/data/3dobjs/base.obj'
Vb = np.array([l.split()[1:4] for l in open(BASE) if l.startswith('v ')], float)
# 실사 몸
j = json.load(open(rd + '/body.json')); b = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, n = j['layout'][k]; return np.frombuffer(b[o:o + n], dt).reshape(-1, w)
R = at('pos', np.float32, 3).astype(float); SW = at('sw', np.float32, 4).astype(float)
SI = at('si', np.uint16, 4).astype(int) if j['layout']['si'][1] == len(R) * 8 else at('si', np.uint8, 4).astype(int)
z = np.load('/home/user/rt/mhbody.npz'); key = np.unique(z['T'] * 100000 + z['TT']); tmh = key // 100000   # 실사 점 k ↔ 기본 메시 점 tmh[k]
nb = len(tmh); m2r = {}
for k in range(nb): m2r.setdefault(int(tmh[k]), k)
ref_b = np.array(sorted(m2r)); ref_r = np.array([m2r[t] for t in ref_b])
# 기본 메시 → 실사 좌표: 머리·목 둘레 대응 점으로 닮음변환을 먼저 맞추고, 나머지는 가까운 대응 점 이동량으로 보정
A = Vb[ref_b]; B = R[ref_r]
sel = B[:, 1] > 130
a0, b0 = A[sel].mean(0), B[sel].mean(0); Ac, Bc = A[sel] - a0, B[sel] - b0
U_, S_, Vt = np.linalg.svd(Ac.T @ Bc); D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U_ @ Vt)); Rm = (U_ @ D @ Vt).T
sc = S_.sum() / (Ac ** 2).sum()
sim = lambda p: (sc * (Rm @ (p - a0).T)).T + b0
res = B - sim(A); tree = cKDTree(sim(A))
def warp(p):
    q = sim(p); d, ix = tree.query(q, 8); w = 1 / np.maximum(d, 0.3) ** 2; w /= w.sum(1, keepdims=True)
    return q + (res[ix] * w[..., None]).sum(1), ix, w
# mhclo
L = [l.split() for l in open(clo) if l.strip() and not l.startswith('#')]
obj = None; scl = {}; refs = []; mode = None
for t in L:
    if mode == 'verts' and len(t) in (1, 9) and all(x.replace('.', '').replace('-', '').replace('e', '').isdigit() for x in t): refs.append(t); continue
    if t[0] == 'obj_file': obj = t[1]
    elif t[0] in ('x_scale', 'y_scale', 'z_scale'): scl[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
    elif t[0] == 'verts': mode = 'verts'
print('refs', len(refs), 'scale', scl)
def axis_scale(V, c, a):
    i, k, s = scl[c]; return abs(V[i, a] - V[k, a]) / s
sb = np.array([axis_scale(Vb, c, a) for a, c in enumerate('xyz')])
pb = []; rv = []
for t in refs:
    if len(t) == 1: v = int(t[0]); pb.append(Vb[v]); rv.append(([v, v, v], [1, 0, 0]))
    else:
        v = [int(x) for x in t[:3]]; w = [float(x) for x in t[3:6]]; d = np.array([float(x) for x in t[6:9]])
        pb.append(sum(w[i] * Vb[v[i]] for i in range(3)) + d * sb); rv.append((v, w))
pb = np.array(pb)
P, ix, ww = warp(pb)
# 뼈 가중치: 가까운 대응 점들의 가중치 합
nbones = len(j['bones']); Wm = np.zeros((len(P), nbones))
for kk in range(8):
    rr = ref_r[ix[:, kk]]
    for c in range(4): np.add.at(Wm, (np.arange(len(P)), SI[rr, c]), SW[rr, c] * ww[:, kk])
top = np.argsort(-Wm, 1)[:, :4]; tw = np.take_along_axis(Wm, top, 1); tw /= tw.sum(1, keepdims=True)
# obj (UV·면)
od_ = os.path.dirname(clo); vt = []; faces = []
for l in open(os.path.join(od_, obj)):
    s = l.split()
    if not s: continue
    if s[0] == 'vt': vt.append([float(s[1]), float(s[2])])
    elif s[0] == 'f': faces.append([tuple(int(x) - 1 if x else -1 for x in (q.split('/') + [''])[:2]) for q in s[1:]])
vt = np.array(vt)
# 점(위치, uv) 쌍으로 다시 번호 매김 + 사각형 → 삼각형
mp = {}; outP = []; outUV = []; outW = []; outI = []; tri = []
def vid(pv):
    if pv not in mp:
        mp[pv] = len(outP); outP.append(P[pv[0]]); outUV.append(vt[pv[1]] if pv[1] >= 0 else [0, 0]); outW.append(pv[0])
    return mp[pv]
for f in faces:
    ids = [vid(q) for q in f]
    for k in range(1, len(ids) - 1): tri.append([ids[0], ids[k], ids[k + 1]])
outP = np.array(outP, np.float32); outUV = np.array(outUV, np.float32); src = np.array(outW); tri = np.array(tri, np.uint32)
# 법선
fn = np.cross(outP[tri[:, 1]] - outP[tri[:, 0]], outP[tri[:, 2]] - outP[tri[:, 0]]); N = np.zeros_like(outP)
for k in range(3): np.add.at(N, tri[:, k], fn)
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
SWo = tw[src].astype(np.float32); SIo = top[src].astype(np.uint16)
parts = [('pos', outP), ('nrm', N.astype(np.float32)), ('uv', outUV), ('sw', SWo), ('si', SIo), ('ind', tri.ravel())]
lay = {}; out = b''
for k, a in parts:
    bb = a.tobytes(); lay[k] = [len(out), len(bb)]; out += bb; out += b'\0' * ((-len(out)) % 4)
open(od + '/hair.bin', 'wb').write(out)
json.dump({'bin': 'hair.bin', 'tex': 'hair.png', 'layout': lay, 'bones': j['bones'], 'rough': 0.55, 'note': 'MakeHuman ' + os.path.basename(clo) + ' (CC0)'}, open(od + '/hair.json', 'w'))
np.save(od + '/_hairpos.npy', outP)
print('hair verts', len(outP), 'tris', len(tri), 'y', round(float(outP[:, 1].min()), 1), round(float(outP[:, 1].max()), 1), 'sim scale', round(float(sc), 3))
