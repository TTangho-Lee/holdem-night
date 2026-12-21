# 옷: 몸과 간격을 둔 겉면 + 사진 윤곽 고리 치마 + 가장자리 두께, 텍스처는 사진 투영
# 설정 d<n>/cloth.json: {"lower": "skirt"|"pants"|"none", "split": 치마 시작 높이 cm(목 조정 좌표), "gap": 윗옷 간격 cm, "gap_skirt": cm, "th": 가장자리 두께 cm,
#                       "hem": 치마 끝 높이(없으면 사진), "sleeve_to_wrist": 0/1, "fabric": {...}}
# python3 cloth.py <n> → d<n>/cloth_top.npz, d<n>/cloth_skirt.npz, d<n>/tex_top.png, d<n>/tex_skirt.png, d<n>/hide_tris.npy
import sys, json, numpy as np, cv2, trimesh, scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from scipy.ndimage import gaussian_filter1d, map_coordinates
sys.path.insert(0, '/home/user/ly')
import mhbody, photocam, common, gl, bake
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
cfg = {'lower': 'skirt', 'split': 86.0, 'gap': 0.35, 'gap_skirt': 0.6, 'th': 0.35, 'sleeve_to_wrist': 0, 'shoes': 1}
try: cfg.update(json.load(open(f'{D}/cloth.json')))
except FileNotFoundError: pass
t = mhbody.topology(); T, TT, VT, bv = t['T'], t['TT'], t['VT'], t['bv']
V0 = np.load(f'{D}/body.npz')['V']; si, sw, names = mhbody.weights(); si = si.astype(int)
wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
R = common.rig(); Wp = R.pose(photocam.PhotoCam(n, 'front').rot)
NV = len(V0); N = gl.vnormals(Va, T)
def bw(pred): m = np.array([pred(x) for x in names], float); return (sw * m[si]).sum(1)
handw = bw(lambda x: 'Hand' in x or 'Finger' in x); footw = bw(lambda x: 'Foot' in x or 'Toe' in x); armw = bw(lambda x: 'Arm' in x or 'Forearm' in x)
cov = np.load(f'{D}/cover.npz'); lab = cov['prob'].argmax(1)
# 목 아래 몸에서 머리카락(1)으로 덮여 사진에 안 보인 점: 이웃(피부/옷/장신구)에서 퍼뜨림 (긴 머리에 가린 등·어깨가 맨살로 남던 것)
_L0, _A0 = common.laplacian(T, NV)
_hid = (lab == 1) & (Va[:, 1] < R.bind['Bip01_Neck'][1, 3] - 2)
print('머리에 가린 몸 점', _hid.sum())
for _ in range(200):
    if not _hid.any(): break
    _oh = np.zeros((NV, 6)); _oh[np.arange(NV), lab] = 1; _oh[_hid] = 0; _oh[:, :2] = 0
    _nb = _A0 @ _oh; _ok = _hid & (_nb.sum(1) > 0)
    if not _ok.any(): break
    lab[_ok] = _nb[_ok].argmax(1); _hid &= ~_ok
# ---- 옷 덮임 정리
L, A = common.laplacian(T, NV)
# 옷을 입힐 때는 젖꼭지 둘레(반지름 4cm)를 매끈하게 편 몸을 씀 (옷 밑 몸은 숨겨지므로 보이는 몸은 그대로)
_uT = np.unique(T); _inT = np.zeros(NV, bool); _inT[_uT] = True
_band = _inT & (np.abs(Va[:, 0]) < 16) & (Va[:, 1] > R.bind['Bip01_Spine1'][1, 3] - 4) & (Va[:, 1] < R.bind['Bip01_Spine2'][1, 3] + 7)
_MA = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
Va = Va.copy(); Va0_ = Va.copy()
_Vsm = Va.copy()
for _ in range(30): _Vsm = 0.5 * _Vsm + 0.5 * (_MA @ _Vsm)
_Nn0 = gl.vnormals(Va, T); _pro = ((Va - _Vsm) * _Nn0).sum(1)  # 튀어나온 정도 (젖꼭지는 가장 뾰족한 곳)
for _sg in (1, -1):
    # MakeHuman 기본 몸의 젖꼭지 점 (모든 딜러가 같은 점 번호, 왼쪽 8444 → 오른쪽은 거울 위치에 가장 가까운 점)
    _i8 = int(cfg.get('nip_v', 8444)); _p8 = Va[_i8] * [_sg * np.sign(Va[_i8, 0]), 1, 1]
    _nip = Va[np.argmin(np.linalg.norm(Va - _p8, axis=1) + 1e3 * ~_inT)]; print('젖꼭지 자리', _nip.round(1)); _NIPS = globals().setdefault('_NIPS', []); _NIPS.append(_nip.copy())
    _w = np.clip(1 - np.linalg.norm(Va - _nip, axis=1) / float(cfg.get('nip_r', 3.5)), 0, 1) * _inT
    for _ in range(int(cfg.get('nip_it', 60))):  # 부피를 지키는 평활 (λ/μ 번갈아): 뾰족한 끝만 펴고 가슴 모양은 그대로
        Va = Va + (_w * 0.6)[:, None] * (_MA @ Va - Va); Va = Va - (_w * 0.63)[:, None] * (_MA @ Va - Va)
N = gl.vnormals(Va, T)  # 편 몸 기준 법선 (원래 법선으로 띄우면 젖꼭지 자리에 옷이 뾰족해짐)
np.save(f'{D}/nipfix.npy', (Va - Va0_).astype(np.float32))  # 보이는 몸에도 같은 평활 (옷 가장자리 위로 젖꼭지가 튀어나오지 않게, pack.py)
cloth = (lab == 4) | ((lab == 5) & (footw > 0.3))
cloth &= handw < 0.3   # 손은 옷 아님
cloth &= wh < 0.3
if cfg.get('no_sleeve'): cloth &= armw < (0.25 if cfg['no_sleeve'] is True else float(cfg['no_sleeve']))   # 민소매: 사진에서 팔이 옷 앞에 겹쳐 옷으로 읽힌 곳 버림
if not cfg['sleeve_to_wrist']: pass
# 몸통·다리의 작은 피부 섬(사진에서 손이 가린 곳 등)은 옷으로, 작은 옷 섬은 피부로
def fix_islands(mask, minsize, region):
    sub = A[mask][:, mask]; nc, lb = connected_components(sub, directed=False)
    idx = np.where(mask)[0]; cnt = np.bincount(lb)
    small = cnt[lb] < minsize
    return idx[small & region[idx]]
inb = np.zeros(NV, bool); inb[bv] = True
torso_leg = (armw < 0.4) & (handw < 0.1) & (wh < 0.3)
cloth[fix_islands(inb & ~cloth, 300, torso_leg)] = True
cloth[fix_islands(inb & cloth, 60, np.ones(NV, bool))] = False
cloth &= inb
# 좁은 틈 메우기 (등 가운데가 사진에서 머리카락에 가려 옷이 아닌 것으로 나온 곳 등): 이웃 k 번 넓혔다가 다시 좁힘
Ab = (A > 0).astype(np.float32)
def dil(m, k):
    for _ in range(k): m = m | (Ab @ m.astype(np.float32) > 0)
    return m
def ero(m, k):
    for _ in range(k): m = m & ~(Ab @ (~m).astype(np.float32) > 0)
    return m
kc = int(cfg.get('close', 4))
cl_ = ero(dil(cloth, kc), kc) & inb & torso_leg
cloth = cloth | cl_
if cfg.get('grow', 0):  # 옷 가장자리를 이웃 k 줄 넓힘 (사진의 목선 털 띠가 잘려 나간 경우)
    _g = dil(cloth, int(cfg['grow'])) & inb & (wh < 0.3) & (handw < 0.1)
    if cfg.get('no_sleeve'): _g &= armw < 0.25
    cloth = cloth | _g
cloth = cloth & dil(ero(cloth, int(cfg.get('open', 1))), int(cfg.get('open', 1)))  # 가장자리 한두 점짜리 뿔 없앰
if cfg.get('arm_band'):  # 어깨 내린 옷의 팔 띠: 윗팔 뼈 축을 따라 t0~t1 cm 둘레 전체를 옷으로 (사진에서 팔 바깥쪽이 덜 잡힘)
    _t0, _t1 = cfg['arm_band']
    for _sd in ('L', 'R'):
        _a = R.bind[f'Bip01_{_sd}_UpperArm'][:3, 3]; _b = R.bind[f'Bip01_{_sd}_Forearm'][:3, 3]; _ax = (_b - _a) / np.linalg.norm(_b - _a)
        _t = (Va - _a) @ _ax; _side = np.sign(Va[:, 0]) == np.sign(_a[0])
        cloth |= _side & inb & (armw > 0.3) & (_t > _t0) & (_t < _t1)
if cfg.get('fill_to_y'):  # 둥근 목(티셔츠 등): 몸통을 이 높이까지 옷으로 (앞은 2.5cm 낮게), 사진에서 목 피부로 잡혀 깊게 파인 목선이 되던 것
    _fy = float(cfg['fill_to_y']) - 2.5 * np.clip((Va[:, 2] - 2) / 4, 0, 1)
    cloth |= inb & (armw < 0.3) & (wh < 0.1) & (handw < 0.1) & (Va[:, 1] < _fy) & (Va[:, 1] > R.bind['Bip01_Spine1'][1, 3] - 10)
if cfg.get('mirror'):  # 좌우 같은 옷(재킷 등): 사진에서 머리카락에 가려 한쪽 어깨가 빠진 것을 반대쪽으로 채움
    from scipy.spatial import cKDTree as _KDm
    _mi = _KDm(Va).query(Va * [-1, 1, 1])[1]
    cloth = cloth | (cloth[_mi] & inb & (wh < 0.3) & (handw < 0.1))
print('옷 점', cloth.sum())
# ---- 윗옷: 부드럽게 한 "옷 확률" 0.5 등고선으로 몸 삼각형을 잘라 가장자리를 매끈하게
split = cfg['split'] if cfg['lower'] == 'skirt' else -1e9
fv = cloth.astype(float)
M_ = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
for _ in range(int(cfg.get('smooth_edge', 10))): fv = 0.5 * fv + 0.5 * (M_ @ fv)
fv[handw > 0.3] = 0; fv[wh > 0.3] = 0
if cfg.get('top_max_y'): fv = np.minimum(fv, np.clip((cfg['top_max_y'] - Va[:, 1]) / 1.0 + 0.5, 0, 1))  # 목 옆으로 올라가는 옷 자락 자름
if cfg['lower'] == 'skirt': fv = np.minimum(fv, np.clip((Va[:, 1] - (split - 1.5)) / 1.0 + 0.5, 0, 1))
ISO = 0.5
selT = np.where((fv[T] >= ISO).any(1) & inb[T].all(1))[0]
vi_, uv_, I_ = mhbody.split_uv(np.zeros((NV, 3)), T[selT], TT[selT], VT)
f_ = fv[vi_]
WB = np.zeros((len(vi_), len(names))); np.add.at(WB, (np.repeat(np.arange(len(vi_)), 4), si[vi_].ravel()), sw[vi_].ravel())
f_ = np.where(np.abs(f_ - ISO) < 0.06, ISO + np.where(f_ >= ISO, 0.06, -0.06), f_)  # 등고선이 점에 너무 붙으면 바늘 삼각형이 생김
newP, newUV, newW, newN, cut_tris = [], [], [], [], []
ekey = {}
def edge_pt(a, b):
    k_ = (min(a, b), max(a, b))
    if k_ in ekey: return ekey[k_]
    t_ = (ISO - f_[a]) / (f_[b] - f_[a])
    newP.append(Va[vi_[a]] * (1 - t_) + Va[vi_[b]] * t_); newUV.append(uv_[a] * (1 - t_) + uv_[b] * t_)
    newW.append(WB[a] * (1 - t_) + WB[b] * t_); newN.append(N[vi_[a]] * (1 - t_) + N[vi_[b]] * t_)
    ekey[k_] = len(vi_) + len(newP) - 1; return ekey[k_]
for tri in I_:
    ins = f_[tri] >= ISO
    if ins.all(): cut_tris.append(list(tri)); continue
    if not ins.any(): continue
    # 안쪽 점부터 돌림
    r_ = int(np.argmax(ins)) if ins.sum() == 1 else int(np.argmin(ins))
    a, b, c = tri[r_], tri[(r_ + 1) % 3], tri[(r_ + 2) % 3]
    if ins.sum() == 1:  # a 만 안
        cut_tris.append([a, edge_pt(a, b), edge_pt(a, c)])
    else:  # a 만 밖, b c 안
        pb, pc = edge_pt(a, b), edge_pt(a, c)
        cut_tris += [[pb, b, c], [pb, c, pc]]
P0 = np.concatenate([Va[vi_], np.array(newP).reshape(-1, 3)]); UV0 = np.concatenate([uv_, np.array(newUV).reshape(-1, 2)])
W0 = np.concatenate([WB, np.array(newW).reshape(-1, len(names))]); N0 = np.concatenate([N[vi_], np.array(newN).reshape(-1, 3)])
It = np.array(cut_tris)
usedv = np.unique(It); mp = -np.ones(len(P0), int); mp[usedv] = np.arange(len(usedv))
P0, UV0, W0, N0, It = P0[usedv], UV0[usedv], W0[usedv], N0[usedv], mp[It]
N0 /= np.linalg.norm(N0, axis=1, keepdims=True)
# 같은 자리 점(UV 이음새로 나뉜 점) 묶기: 위치를 같이 움직이게
keyp = np.round(P0 * 1000).astype(np.int64); _, wid, winv = np.unique(keyp, axis=0, return_index=True, return_inverse=True); winv = winv.ravel()
nw = len(wid); Iw = winv[It]
Pw = P0[wid] + N0[wid] * cfg['gap']
bodym = trimesh.Trimesh(Va, T[inb[T].all(1)], process=False)
# 옷이 닿는 몸은 매끈하게 (젖꼭지·작은 굴곡이 옷 위로 비치지 않게): 부피를 지키는 평활
_u = np.unique(T); _mp = -np.ones(len(Va), int); _mp[_u] = np.arange(len(_u))
_full = trimesh.Trimesh(Va[_u].copy(), _mp[T], process=False); trimesh.smoothing.filter_taubin(_full, lamb=0.5, nu=-0.53, iterations=int(cfg.get('body_smooth', 80)))
Vs_ = Va.copy(); Vs_[_u] = np.asarray(_full.vertices); _tor = (np.abs(Va[:, 0]) < 16) & (Va[:, 1] > R.bind['Bip01_Spine1'][1, 3] + 3) & (Va[:, 1] < R.bind['Bip01_Spine2'][1, 3] + 7) & (armw < 0.2) & np.isin(np.arange(len(Va)), _u)
_ib = np.where(_tor)[0][np.argmax(Va[_tor, 2])]; _yb, _zb = Va[_ib, 1], Va[_ib, 2]
_chest = np.clip(1 - np.abs(Va[:, 1] - _yb) / 8, 0, 1) * np.clip((Va[:, 2] - (_zb - 7)) / 3, 0, 1) * (N[:, 2] > 0.2)
Vs_ = Va + np.clip(((Vs_ - Va) * N).sum(1, keepdims=True), -float(cfg.get('shrink_max', 1.6)) * _chest[:, None], 3.0) * N  # 바깥으로만 (오목한 곳을 메움, 볼록한 곳은 그대로)
bodym = trimesh.Trimesh(Vs_, T[inb[T].all(1)], process=False); print("가슴 평활", round(float(_chest.sum()),1), "최대 안쪽", round(float(np.min(((Vs_ - Va) * N).sum(1))),2), "가슴높이", round(float(_yb),1))
from scipy.spatial import cKDTree as _KD
_, _nn = _KD(Va[_u]).query(Pw); Pw = Pw + (Vs_ - Va)[_u][_nn]  # 처음 옷 자리도 매끈한 몸 기준
Lw, Aw = common.laplacian(Iw, nw); Mw = sp.diags(1 / np.maximum(np.asarray(Aw.sum(1)).ravel(), 1)) @ Aw
Ew = np.sort(np.concatenate([Iw[:, [0, 1]], Iw[:, [1, 2]], Iw[:, [2, 0]]]), 1); uew, cew = np.unique(Ew, axis=0, return_counts=True)
bedges = uew[cew == 1]; bnd = np.unique(bedges)
isb = np.zeros(nw, bool); isb[bnd] = True
for it in range(int(cfg.get('relax', 12))):
    Q = Mw @ Pw; Pw[~isb] = 0.5 * Pw[~isb] + 0.5 * Q[~isb]
    Q = Mw @ Pw; Pw[isb] = 0.8 * Pw[isb] + 0.2 * Q[isb]  # 가장자리도 살짝 (매끈한 선)
    cp, dist, tid = trimesh.proximity.closest_point(bodym, Pw)
    nrm = bodym.face_normals[tid]; inside = ((Pw - cp) * nrm).sum(1) < cfg['gap'] * 0.8
    Pw[inside] = cp[inside] + nrm[inside] * cfg['gap'] * 0.8
# 가장자리 선 자체를 고리 방향으로 매끈하게 (잘린 삼각형 때문에 톱니처럼 들쭉날쭉 → 접힌 띠 뒷면이 검은 뿔처럼 보였음)
_bn = {}
for a_, b_ in bedges: _bn.setdefault(a_, []).append(b_); _bn.setdefault(b_, []).append(a_)
_bl = np.array(list(_bn)); _nb = [np.array(_bn[b]) for b in _bl]
for it in range(int(cfg.get('edge_loop_smooth', 10))):
    Pw[_bl] = 0.5 * Pw[_bl] + 0.5 * np.array([Pw[x].mean(0) for x in _nb])
    if it % 5 == 4:
        cp, dist, tid = trimesh.proximity.closest_point(bodym, Pw[_bl])
        nrm = bodym.face_normals[tid]; inside = ((Pw[_bl] - cp) * nrm).sum(1) < cfg['gap'] * 0.8
        Pw[_bl[inside]] = cp[inside] + nrm[inside] * cfg['gap'] * 0.8
for it in range(4):  # 가장자리 바로 안쪽 점들도 따라오게
    Q = Mw @ Pw; Pw[~isb] = 0.5 * Pw[~isb] + 0.5 * Q[~isb]
cp, dist, tid = trimesh.proximity.closest_point(bodym, Pw)  # 몸이 옷을 뚫고 나오지 않게 한 번 더
nrm = bodym.face_normals[tid]; inside = ((Pw - cp) * nrm).sum(1) < cfg['gap'] * 0.8
Pw[inside] = cp[inside] + nrm[inside] * cfg['gap'] * 0.8
# 가슴 쪽 옷은 몸(밑은 숨김)과 상관없이 더 매끈하게: 천이 젖꼭지 같은 작은 굴곡을 덮어 펴짐
_wch = np.clip(1 - np.abs(Pw[:, 1] - _yb) / 7, 0, 1) * np.clip((Pw[:, 2] - (_zb - 7)) / 3, 0, 1) * ~isb
for it in range(int(cfg.get('chest_smooth', 0))):
    Q = Mw @ Pw; Pw += (_wch * 0.5)[:, None] * (Q - Pw)
# 젖꼭지 둘레 옷 면을 한 번 더 부피를 지키며 평활 (옷 자체에 작은 뿔이 남지 않게)
for _np_ in globals().get('_NIPS', []):
    _wn = np.clip(1.5 - np.linalg.norm(Pw - _np_, axis=1) / 2.5, 0, 1) * ~isb
    print('옷 젖꼭지 평활 점', int((_wn > 0).sum()))
    for _ in range(int(cfg.get('nip_cloth_it', 60))):
        Q = Mw @ Pw; Pw += (_wn * 0.7)[:, None] * (Q - Pw)
# 가장자리 두께: 경계 고리를 몸 쪽으로 접어 넣은 띠 (치마와 이어지는 아래 경계는 빼고)
cpb, _, _ = trimesh.proximity.closest_point(bodym, Pw[bnd])
# 접힌 띠는 옷 법선 반대(안쪽)로만: 가장 가까운 몸 점 쪽으로 접으면 가슴골처럼 오목한 곳에서 띠가 위로 솟아 안쪽 면이 보였음
_Nw = trimesh.Trimesh(Pw, Iw, process=False).vertex_normals[bnd]
_dep = np.clip(np.linalg.norm(cpb - Pw[bnd], axis=1) * 0.85, 0.15, 0.6)
rimw = Pw[bnd] - _Nw * _dep[:, None] + np.array([0, -cfg['th'] * 0.3, 0])
bpos = {b: i for i, b in enumerate(bnd)}
# 원래(UV 나뉜) 점으로 되돌리기
# 몸 겉면과 반대로 뒤집힌 옷 삼각형(가장자리 근처)은 버림: 검은 뒷면 조각으로 보였음
_fn = np.cross(Pw[Iw[:, 1]] - Pw[Iw[:, 0]], Pw[Iw[:, 2]] - Pw[Iw[:, 0]]); _fn /= np.maximum(np.linalg.norm(_fn, axis=1, keepdims=True), 1e-9)
_cp, _, _tid = trimesh.proximity.closest_point(bodym, Pw[Iw].mean(1)); _bnrm = bodym.face_normals[_tid]
_near = isb[Iw].any(1) | (Mw @ isb.astype(float) > 0)[Iw].any(1)
_flip = ((_fn * _bnrm).sum(1) < 0.0) & _near
print('뒤집힌 가장자리 삼각형 버림', int(_flip.sum()))
It = It[~_flip]; Iw = Iw[~_flip]
TOP_P = Pw[winv]; TOP_UV = UV0; TOP_W = W0
rimP, rimUV, rimW, rimI = [], [], [], []
first = {}
for j_, w_ in enumerate(winv): first.setdefault(w_, j_)
base = len(TOP_P)
rid = {}
for b in bnd:
    rid[b] = base + len(rimP); rimP.append(rimw[bpos[b]]); rimUV.append(UV0[first[b]]); rimW.append(W0[first[b]])
for a_, b_ in bedges:
    if cfg['lower'] == 'skirt' and max(Pw[a_, 1], Pw[b_, 1]) < split + 0.5: continue
    A_, B_ = first[a_], first[b_]
    rimI += [[A_, B_, rid[b_]], [A_, rid[b_], rid[a_]]]
TOP_P = np.concatenate([TOP_P, np.array(rimP)]); TOP_UV = np.concatenate([TOP_UV, np.array(rimUV)]); TOP_W = np.concatenate([TOP_W, np.array(rimW)])
TOP_I = np.concatenate([It, np.array(rimI, int).reshape(-1, 3)])
# 뼈 가중치를 옷 면을 따라 부드럽게: 몸 가중치 그대로면 팔·어깨가 움직일 때 가슴 끝 같은 곳이 뾰족하게 당겨짐 (게임에서 젖꼭지처럼 보였음)
_k = np.round(TOP_P * 100).astype(np.int64); _, _wi, _wv = np.unique(_k, axis=0, return_index=True, return_inverse=True); _wv = _wv.ravel()
_E = np.concatenate([TOP_I[:, [0, 1]], TOP_I[:, [1, 2]], TOP_I[:, [2, 0]]]); _E = _wv[_E]
_Aw = sp.coo_matrix((np.ones(len(_E) * 2), (np.concatenate([_E[:, 0], _E[:, 1]]), np.concatenate([_E[:, 1], _E[:, 0]]))), shape=(len(_wi), len(_wi))).tocsr(); _Aw.data[:] = 1
_Mw = sp.diags(1 / np.maximum(np.asarray(_Aw.sum(1)).ravel(), 1)) @ _Aw
_Ww = np.zeros((len(_wi), TOP_W.shape[1])); np.add.at(_Ww, _wv, TOP_W); _Ww /= np.bincount(_wv)[:, None]
for _ in range(int(cfg.get('w_smooth', 8))): _Ww = 0.5 * _Ww + 0.5 * (_Mw @ _Ww)
TOP_W = _Ww[_wv]
o4 = np.argsort(-TOP_W, 1)[:, :4]; TOP_SI = o4; TOP_SW = np.take_along_axis(TOP_W, o4, 1); TOP_SW /= np.maximum(TOP_SW.sum(1, keepdims=True), 1e-9)
print('윗옷 점', len(TOP_P), '삼각형', len(TOP_I))
cloth = fv >= ISO
# ---- 텍스처 굽기 (자세 잡은 옷: 원래 몸 점의 뼈 가중치로)
Pp_top = R.skin(TOP_P, TOP_SI, TOP_SW, Wp, names)
views = []
for v in ('front', 'side', 'back'):
    pc = photocam.PhotoCam(n, v)
    views.append(bake.View(v, pc.proj, pc.vdir, cv2.imread(f'{IN}/{v}.png'), cv2.imread(f'{IN}/{v}_cls.png', 0), [4, 5], weight=1.0, power=2.0, erode=2))
col, w, cv_ = bake.bake(views, Pp_top, TOP_I, TOP_UV, 2048, match=False)
kn = w > 1e-6
if cfg.get('mirror'):  # 사진에서 못 본 텍셀(머리카락에 가린 어깨 등)은 좌우 반대 자리 텍셀 색으로
    _pos, _nrm, _cov = bake.texel_map(Pp_top, TOP_I, TOP_UV, 2048)
    from scipy.spatial import cKDTree as _KDt
    _kn = kn & _cov; _un = (~kn) & _cov
    if _kn.any() and _un.any():
        _tr = _KDt(_pos[_kn]); _d, _j = _tr.query(_pos[_un] * [-1, 1, 1])
        _ok = _d < 1.5; _ci = col[_kn][_j]; _tmp = col[_un]; _tmp[_ok] = _ci[_ok]; col[_un] = _tmp
        _k2 = kn.copy(); _uu = np.where(_un.ravel())[0]; _k2.ravel()[_uu[_ok]] = True; kn = _k2
tex_top = np.where(kn[..., None], col, bake.fill(col, kn))
cv2.imwrite(f'{D}/tex_top.png', np.clip(tex_top, 0, 255).astype(np.uint8))
np.savez(f'{D}/cloth_top.npz', P=TOP_P, UV=TOP_UV, I=TOP_I, si=TOP_SI, sw=TOP_SW)
# ---- 치마: 사진 옷 윤곽 고리
hide = cloth[T].all(1)
if cfg['lower'] == 'skirt':
    cams = {v: photocam.PhotoCam(n, v) for v in ('front', 'side', 'back')}; clsd = {v: cv2.imread(f'{IN}/{v}_cls.png', 0) for v in cams}
    def cl_at(v, P):
        q, _ = cams[v].proj(P); c = clsd[v]; H, W = c.shape
        x = np.clip(np.round(q[:, 0]).astype(int), 0, W - 1); y = np.clip(np.round(q[:, 1]).astype(int), 0, H - 1); return c[y, x]
    Pp = R.skin(Va, si, sw, Wp, names)  # 사진 자세 (다리는 사진 자세)
    xs = np.arange(-40, 40, 0.25); zs = np.arange(-40, 40, 0.25)
    hem = cfg.get('hem')
    rows = []; y = split + 2.0
    cz = float(Va[(np.abs(Va[:, 1] - split) < 2) & inb][:, 2].mean())
    while y > 1:
        ex = []
        def run(vals, m, c0):  # c0 근처에서 이어진 옷 칸 구간 (손 등 떨어진 조각 빼기, 작은 틈 2cm 는 이음)
            if not m.any(): return None
            mm = m.copy().astype(np.uint8); mm = cv2.morphologyEx(mm[None], cv2.MORPH_CLOSE, np.ones((1, 9), np.uint8))[0] > 0
            i0 = int(np.argmin(np.abs(vals - c0)))
            if not mm[i0]:
                cand = np.where(mm)[0]; i0 = cand[np.argmin(np.abs(cand - i0))]
            a = i0
            while a > 0 and mm[a - 1]: a -= 1
            b = i0
            while b < len(mm) - 1 and mm[b + 1]: b += 1
            return vals[a], vals[b]
        for v in ('front', 'back'):
            c = cl_at(v, np.stack([xs, np.full_like(xs, y), np.zeros_like(xs)], 1)); r_ = run(xs, c == 4, 0.0)
            if r_: ex.append(r_)
        c = cl_at('side', np.stack([np.zeros_like(zs), np.full_like(zs, y), zs], 1)); r_ = run(zs, c == 4, 0.0)
        m = np.zeros_like(zs, bool)
        if r_: m = (zs >= r_[0]) & (zs <= r_[1])
        if not ex or not m.any():
            if hem is None or y < hem: break
        if ex and m.any(): rows.append((y, min(e[0] for e in ex), max(e[1] for e in ex), zs[m].min(), zs[m].max()))
        y -= 1.0
    rows = np.array(rows); print('치마 높이', rows[0, 0], '~', rows[-1, 0])
    DP = 4.0; PH = np.radians(np.arange(0, 360, DP)); NP = len(PH)
    sx, cx_ = np.sin(PH), np.cos(PH)
    RR = []
    legs = trimesh.Trimesh(Va, T[inb[T].all(1) & (armw[T] < 0.3).all(1)], process=False)
    for (y, xl, xr, zb, zf) in rows:
        a = np.where(sx >= 0, max(xr, 3), max(-xl, 3)); b = np.where(cx_ >= 0, max(zf - cz, 3), max(cz - zb, 3)); p = 2.2
        r = 1 / ((np.abs(sx) / a) ** p + (np.abs(cx_) / b) ** p) ** (1 / p)
        o = np.tile([0, y, cz], (NP, 1)); d = np.stack([sx, 0 * sx, cx_], 1)
        loc, ri, _ = legs.ray.intersects_location(o, d, multiple_hits=True); rb_ = np.zeros(NP)
        if len(ri): np.maximum.at(rb_, ri, np.linalg.norm(loc - o[ri], axis=1))
        RR.append(np.maximum(r, rb_ + cfg['gap_skirt']))
    RR = np.array(RR); RR = gaussian_filter1d(gaussian_filter1d(RR, 1.5, axis=0, mode='nearest'), 1.5, axis=1, mode='wrap')
    nr = len(rows)
    G = np.stack([np.sin(PH)[None] * RR, np.broadcast_to(rows[:, :1], RR.shape), cz + np.cos(PH)[None] * RR], -1)
    G = np.concatenate([G, G[:, :1]], 1)  # 이음 (뒤 가운데: φ=180 이 아닌 0 = 앞... 텍스처 이음은 φ=0)
    # 치마 위쪽은 윗옷 안쪽으로 1cm 겹쳐 올라감, 아래 끝은 두께 띠
    PS = G.reshape(-1, 3); UVS = np.stack(np.meshgrid(np.arange(NP + 1) / NP, 1 - np.arange(nr) / (nr - 1)), -1).reshape(-1, 2)
    idx = np.arange(nr * (NP + 1)).reshape(nr, NP + 1)
    a_, b_, c_, d_ = idx[:-1, :-1], idx[:-1, 1:], idx[1:, :-1], idx[1:, 1:]
    IS = np.concatenate([np.stack([a_, c_, b_], -1).reshape(-1, 3), np.stack([b_, c_, d_], -1).reshape(-1, 3)])
    hemP = G[-1] * [1, 1, 1] + 0; ctr = np.array([0, rows[-1, 0], cz]); hin = hemP + (ctr - hemP) * np.array([1, 0, 1]) * (cfg['th'] * 1.5 / np.maximum(np.linalg.norm((hemP - ctr) * [1, 0, 1], axis=1, keepdims=True), 1e-6)) + [0, 0.25, 0]
    b0 = len(PS); PS = np.concatenate([PS, hin]); UVS = np.concatenate([UVS, UVS[idx[-1]]])
    hl = idx[-1]; hi = b0 + np.arange(NP + 1)
    IS = np.concatenate([IS, np.stack([hl[:-1], hl[1:], hi[:-1]], 1), np.stack([hl[1:], hi[1:], hi[:-1]], 1)])
    # 텍스처: (φ, y) 공간
    Pps = PS.copy()  # 치마는 사진 자세 = 바인드 (다리 회전 무시)
    sv = []
    for v in ('front', 'side', 'back'):
        pc = cams[v]; sv.append(bake.View(v, pc.proj, pc.vdir, cv2.imread(f'{IN}/{v}.png'), clsd[v], [4], weight=1.0, power=2.0, erode=2))
    col, w, _ = bake.bake(sv, Pps, IS, UVS, 1024, match=False)
    kn = w > 1e-6; tex_s = np.where(kn[..., None], col, bake.fill(col, kn))
    cv2.imwrite(f'{D}/tex_skirt.png', np.clip(tex_s, 0, 255).astype(np.uint8))
    np.savez(f'{D}/cloth_skirt.npz', P=PS, UV=UVS, I=IS, cz=cz)
    print('치마 점', len(PS), '삼각형', len(IS))
    hide |= (Va[T][:, :, 1].max(1) < rows[0, 0] - 1.0) & (Va[T][:, :, 1].min(1) > rows[-1, 0] + 3.0) & (armw[T] < 0.3).all(1)
# 옷 밑 몸 삼각형 숨기기: 옷 덮인 점에서 한 고리 안쪽만 (가장자리는 남겨 틈이 안 보이게)
inner = cloth.copy()
for _ in range(2):
    nb_out = (A @ (~inner).astype(float)) > 0; inner &= ~nb_out
hide &= inner[T].all(1) | ((cfg['lower'] == 'skirt') & hide)
# 숨긴 몸 삼각형 중 실제로 윗옷이 덮지 않는 것은 다시 보이게 (가장자리를 매끈하게 다듬으며 옷선이 내려간 곳: 몸 안쪽이 검은 삼각형 구멍으로 보였음)
_hi = np.where(hide)[0]; _bm = trimesh.Trimesh(Va, T, process=False); _C = Va[T[_hi]].mean(1); _Nn = _bm.face_normals[_hi]
_top = (_C[:, 1] > split + 1.0) if cfg['lower'] == 'skirt' else np.ones(len(_hi), bool)
_cm = trimesh.Trimesh(TOP_P, TOP_I, process=False); _o = _C + _Nn * 0.02
_loc, _ri, _ = _cm.ray.intersects_location(_o[_top], _Nn[_top], multiple_hits=False)
_hit = np.zeros(_top.sum(), bool); _hit[_ri] = np.linalg.norm(_loc - _o[_top][_ri], axis=1) < 3.0
_o2 = _C[_top] - _Nn[_top] * 0.02; _l2, _r2, _ = _cm.ray.intersects_location(_o2, -_Nn[_top], multiple_hits=False)  # 옷이 몸 바로 뒤에 있으면(몸이 옷을 뚫음) 숨긴 채로
_hit[_r2[np.linalg.norm(_l2 - _o2[_r2], axis=1) < 2.0]] = True
_bad = _hi[_top][~_hit]; hide[_bad] = False; print('덮이지 않아 다시 보이게 한 몸 삼각형', len(_bad))
np.save(f'{D}/hide_tris.npy', np.where(hide)[0])
# 옷 가장자리 근처의 덮인 몸(숨기지 않은 띠)은 안쪽으로 살짝 눌러 넣음: 큰 몸 삼각형이 옷 위로 톱니처럼 보이지 않게
_tk = cloth & ~inner; _tk = _tk | (cloth & ((A @ _tk.astype(float)) > 0))
_tw = np.zeros(NV); _tw[_tk] = 1.0
for _ in range(3): _tw = np.maximum(_tw, 0.5 * (_MA @ _tw)) * cloth  # 덮인 쪽으로만 부드럽게
_sh = np.minimum(((Vs_ - Va) * N).sum(1), 0) * cloth  # 옷 충돌에 쓴 가슴 평활 몸이 안으로 들어간 만큼 보이는 몸도 (옷 밖으로 몸이 비치지 않게)
_Vf = Va + N * (_sh - _tw * float(cfg.get('tuck', 0.7)))[:, None]
# 마지막 보장: 옷에 덮인 몸 점이 옷 겉면보다 바깥(또는 0.3cm 안)이면 옷 안쪽 0.3cm 로 밀어 넣음 (젖꼭지 등이 옷을 뚫지 않게)
_cv = np.where(np.isin(np.arange(NV), np.unique(T)) & (wh < 0.3) & (handw < 0.3))[0]  # 덮인 점만이 아니라 모든 몸 점 (옷선 근처 젖꼭지 등)
_cmf = trimesh.Trimesh(TOP_P, TOP_I, process=False)
_cpp, _dd, _tt = trimesh.proximity.closest_point(_cmf, _Vf[_cv]); _fn = _cmf.face_normals[_tt]
_sg = ((_Vf[_cv] - _cpp) * _fn).sum(1)  # 옷 겉면 기준 몸 점 위치 (+ 는 옷 밖)
_lat = np.linalg.norm((_Vf[_cv] - _cpp) - _sg[:, None] * _fn, axis=1)  # 옷 가장자리 옆(덮이지 않은 곳)은 빼려고: 법선 방향으로 바로 위·아래인 점만
_Nf = gl.vnormals(_Vf, T)[_cv]; _al = (_Nf * _fn).sum(1)  # 몸 점 법선과 옷 면 법선이 같은 쪽일 때만 (목둘레 안쪽 접힘 면에 목 피부가 끌려 내려가 주름·검은 틈이 생겼음)
_pz = np.where((_dd < 3.0) & (_sg > -0.3) & (_lat < 0.15) & (_al > 0.6) & (np.linalg.norm(_Vf[_cv] - (_cpp - _fn * 0.3), axis=1) < 1.5))[0]
_Vf[_cv[_pz]] = _cpp[_pz] - _fn[_pz] * 0.3
print('옷 밖으로 나온 몸 점 밀어 넣음', len(_pz))
np.save(f'{D}/nipfix.npy', (_Vf - Va0_).astype(np.float32))
print('숨길 몸 삼각형', hide.sum())
