# 게임 파일로 묶기: <PACK>/d<n>/layers/{layers.json, *.bin, *.jpg/webp}, <PACK>/d<n>/dealer.json (저장소 dealer.json + layers + neck)
# python3 pack.py <n> <PACK 폴더>
import sys, os, json, numpy as np, cv2
sys.path.insert(0, '/home/user/ly')
import mhbody, parts, common, gl
n = int(sys.argv[1]); PACK = sys.argv[2]; D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
OUT = f'{PACK}/d{n}/layers'; os.makedirs(OUT, exist_ok=True)
for f_ in os.listdir(OUT): os.remove(f'{OUT}/{f_}')
REPO = '/home/claude/holdem-night/client/avatars/dealers'
t = mhbody.topology(); T, TT, VT = t['T'], t['TT'], t['VT']
V0 = np.load(f'{D}/body.npz')['V']; si, sw, names = mhbody.weights(); si = si.astype(int)
if os.path.exists(f'{D}/nipfix.npy'): V0 = V0 + np.load(f'{D}/nipfix.npy')
k, s = common.neck(n); wh = common.head_weight(si, sw, names)
R = common.rig()
nb = len(names); idx = {nm: i for i, nm in enumerate(names)}
hide = set(np.load(f'{D}/hide_tris.npy').tolist()) if os.path.exists(f'{D}/hide_tris.npy') else set()
head, body, remap = parts.split()
_tl = parts.islands(); hide |= set(np.where(np.isin(_tl, [3, 6]))[0].tolist())  # 눈 구멍 안쪽 막(눈알 앞을 가림)은 뺌
# 손: MakeHuman 손은 손가락이 뭉쳐 보여서, 원래 모델(F08)의 손을 남겨 쓰고(dealers.js) 이 몸의 손은 숨김. 피부색은 handTint 로 맞춤
_hm = np.array([('Hand' in x or 'Finger' in x) for x in names], float); _handw = (sw * _hm[si]).sum(1)
F08HANDS = os.environ.get('F08HANDS', '1') == '1'
if F08HANDS: hide |= set(np.where((_handw[T] > 0.5).all(1))[0].tolist())
layers = []
def jpg(src, dst, size=None, q=90):
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    if size: im = cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f'{OUT}/{dst}', im, [cv2.IMWRITE_JPEG_QUALITY, q] if dst.endswith('.jpg') else [cv2.IMWRITE_WEBP_QUALITY, q])
def top4(W):
    o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w /= np.maximum(w.sum(1, keepdims=True), 1e-9); return o, w
def unadjust(P, si_, sw_):
    w_ = common.head_weight(si_, sw_, names); return common.neck_adjust(P, w_, k, s, inverse=True)
# ---- 몸 (머리·몸 부위)
for name, sel, tex, size in (('head', head, 'tex_head.png', 2048), ('body', body, 'tex_body.png', 1024)):
    tri_ids = np.where(sel)[0]; keep = ~np.isin(tri_ids, list(hide))
    vi, uv, I = mhbody.split_uv(V0, T, TT, VT, tri_ids[keep])
    UV = remap(uv) if name == 'head' else uv
    # 법선은 머리·몸 이음새에서 같게: 전체 몸에서 계산한 법선을 씀
    Nall = gl.vnormals(V0, T)
    info = mhbody.write_part(OUT, name, V0[vi], I, UV, si[vi], sw[vi], N=Nall[vi])
    jpg(f'{D}/{tex}', f'{name}.jpg', size)
    layers.append({'name': name, 'kind': 'skin', 'map': f'{name}.jpg', **info})
# ---- 윗옷
if os.path.exists(f'{D}/cloth_top.npz'):
    c = np.load(f'{D}/cloth_top.npz'); P = unadjust(c['P'], c['si'], c['sw'])
    info = mhbody.write_part(OUT, 'top', P, c['I'], c['UV'], c['si'], c['sw'])
    jpg(f'{D}/tex_top.png', 'top.jpg', 2048)
    cfg = json.load(open(f'{D}/cloth.json')) if os.path.exists(f'{D}/cloth.json') else {}
    layers.append({'name': 'top', 'kind': 'cloth', 'map': 'top.jpg', 'fabric': cfg.get('fabric_top', cfg.get('fabric', [0.8, 0.5, 0.5])), **info})
# ---- 치마 (게임 skirtMesh 와 같은 뼈 가중치)
def sm(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
if os.path.exists(f'{D}/cloth_skirt.npz'):
    c = np.load(f'{D}/cloth_skirt.npz'); P = c['P']
    W = np.zeros((len(P), nb))
    for i, v in enumerate(P):
        front = 0.12 + 0.88 * sm(0.5 + v[2] / 12); leg = front * sm((95 - v[1]) / 25); calf = leg * sm((53 - v[1]) / 12); thigh = leg - calf
        sL = sm((v[0] + 5) / 10)
        if v[1] > 104:
            a = sm((v[1] - 104) / 10); b = sm((v[1] - 116) / 10)
            W[i, idx['Bip01_Pelvis']] += 1 - a; W[i, idx['Bip01_Spine1']] += a * (1 - b); W[i, idx['Bip01_Spine2']] += a * b
        else:
            W[i, idx['Bip01_Pelvis']] += 1 - leg; W[i, idx['Bip01_L_Thigh']] += thigh * sL; W[i, idx['Bip01_R_Thigh']] += thigh * (1 - sL)
            W[i, idx['Bip01_L_Calf' if v[0] >= 0 else 'Bip01_R_Calf']] += calf
    si_, sw_ = top4(W)
    info = mhbody.write_part(OUT, 'skirt', P, c['I'], c['UV'], si_, sw_)
    jpg(f'{D}/tex_skirt.png', 'skirt.jpg', 1024)
    cfg = json.load(open(f'{D}/cloth.json')) if os.path.exists(f'{D}/cloth.json') else {}
    layers.append({'name': 'skirt', 'kind': 'cloth', 'clip': 1, 'map': 'skirt.jpg', 'fabric': cfg.get('fabric_skirt', cfg.get('fabric', [0.8, 0.5, 0.5])), **info})
# ---- 머리카락 (턱 위 = 머리뼈, 턱~어깨 = 목, 그 아래 = 등뼈)
if os.path.exists(f'{D}/hairshell.npz'):
    h = np.load(f'{D}/hairshell.npz'); P = h['P']; eye_y = float(h['eye_y'])
    chin = eye_y - 10.0; shoulder = R.bind['Bip01_L_UpperArm'][1, 3] + 3
    W = np.zeros((len(P), nb))
    a = sm((P[:, 1] - (chin - 3)) / 6.0)          # 1 = 머리
    b = sm((P[:, 1] - (shoulder - 4)) / 8.0)       # 1 = 목 높이 위
    W[:, idx['Bip01_Head']] = a; W[:, idx['Bip01_Neck']] = (1 - a) * b; W[:, idx['Bip01_Spine2']] = (1 - a) * (1 - b)
    si_, sw_ = top4(W)
    P = unadjust(P, si_, sw_)
    for li, nm in ((0, 'hair'), (1, 'hair_in')):
        m = h['layer'] == li; sel = np.where(m)[0]; mp = -np.ones(len(P), int); mp[sel] = np.arange(len(sel))
        if not len(sel): continue
        I = mp[h['I']]; I = I[(I >= 0).all(1)]
        info = mhbody.write_part(OUT, nm, P[sel], I, h['UV'][sel], si_[sel], sw_[sel])
        layers.append({'name': nm, 'kind': 'hair', 'map': 'hair.webp', 'dark': 0.45 if li else 1.0, **info})
    jpg(f'{D}/tex_hair.png', 'hair.webp', None, 88)
# ---- 머리 장식 (모자·쪽머리 등): 머리뼈
import glob
for fa in sorted(glob.glob(f'{D}/acc_*.npz')):
    nm = os.path.basename(fa)[4:-4]; a_ = np.load(fa); P = a_['P']
    if 'si' in a_: si_, sw_ = a_['si'].astype(int), a_['sw']  # 몸에 붙는 장식(어깨끈 등)
    else: W = np.zeros((len(P), nb)); W[:, idx['Bip01_Head']] = 1; si_, sw_ = top4(W)
    P = unadjust(P, si_, sw_)
    info = mhbody.write_part(OUT, 'acc_' + nm, P, a_['I'], a_['UV'], si_, sw_)
    jpg(f'{D}/tex_acc_{nm}.png', f'acc_{nm}.jpg', 1024)
    kind = 'hair' if nm == 'bun' else 'cloth'
    layers.append({'name': 'acc_' + nm, 'kind': kind, 'map': f'acc_{nm}.jpg', **({'fabric': [0.9, 0.5, 0.5]} if kind == 'cloth' else {'dark': 1.0}), **info})
# ---- 눈: F08 눈 텍스처의 홍채를 사진 홍채 색으로
eye = cv2.imread('/home/user/dz/src/Female_Adult_08/head_color.png'); H_, W_ = eye.shape[:2]
Lm = np.load(f'{D}/face_lm.npy'); Lm = np.stack([Lm[:, 0], -Lm[:, 1]], 1); fimg = cv2.imread(f'{IN}/face.png')
iris = []
for c_, rr in ((468, [469, 470, 471, 472]), (473, [474, 475, 476, 477])):
    cx, cy = Lm[c_, 0], -Lm[c_, 1]; r_ = np.mean([np.hypot(Lm[j, 0] - cx, -Lm[j, 1] - cy) for j in rr])
    yy, xx = np.mgrid[0:fimg.shape[0], 0:fimg.shape[1]]; d_ = np.hypot(xx - cx, yy - cy)
    ring = (d_ > r_ * 0.45) & (d_ < r_ * 0.9); px = fimg[ring].astype(float); lu = px.mean(1)
    px = px[(lu > np.percentile(lu, 15)) & (lu < np.percentile(lu, 80))]; iris.append(np.median(px, 0))
iris = np.mean(iris, 0); print('홍채 BGR', np.round(iris))
cx, cy, rr = int(0.262 * W_), int(0.93 * H_), int(0.065 * W_)
yy, xx = np.mgrid[0:H_, 0:W_]; m = np.hypot(xx - cx, yy - cy) < rr
lum = eye.astype(float).mean(2); sel = m & (lum < 150)
ref = np.median(lum[sel]) if sel.any() else 100
new = eye.astype(float)
# 흰자: 홍채 원 밖은 깨끗한 흰자색 (원래 그림의 눈꺼풀 그늘·핏줄 빼고), 가장자리로 갈수록 조금 어둡게
dist_ = np.hypot(xx - cx, yy - cy); r_ir = 0.27 * rr; sel = sel & (dist_ < r_ir * 1.05)
scl = m & (dist_ > r_ir + 1.5)
SCL = np.array([224.0, 226, 232]); fall = np.clip(1 - (dist_ - r_ir) / (rr - r_ir), 0, 1)
new[scl] = SCL * (0.78 + 0.22 * fall[scl])[:, None]
new[sel] = np.clip(iris[None] * (lum[sel] / max(ref, 1))[:, None] * 1.05, 0, 255)
cv2.imwrite(f'{OUT}/eye.jpg', cv2.resize(new.astype(np.uint8), (1024, 1024), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 90])
json.dump({'layers': layers, 'bones': names, 'eye': 'eye.jpg', 'note': 'MakeHuman base mesh (CC0) fitted to Rocketbox F08 bones; layered body / hair / clothes built from photos; positions bind space cm'}, open(f'{OUT}/layers.json', 'w'))
meta = json.load(open(f'{REPO}/d{n}/dealer.json'))
for kk in ('real', 'skirt', 'hat', 'hairFrom', 'trim', 'hairPuff', 'dropFrontCards'): meta.pop(kk, None)
meta['layers'] = 'layers/'; meta['neck'] = [k, s]
if os.path.exists(f'{D}/eye.json'): meta['eyeOff'] = json.load(open(f'{D}/eye.json'))
if F08HANDS:  # 원래 손 텍스처(F08 원본 body_color.jpg 의 손 칸) 색 → 이 몸 피부색 비율 (선형 색 곱)
    import f08parts
    _F = f08parts.F8(); _nm = [b['name'] for b in _F['bones']]; _t8 = np.arange(len(_F['P'])).reshape(-1, 3)
    _dom = np.array([_nm[_F['si'][v, np.argmax(_F['sw'][v])]] for v in range(len(_F['P']))])
    _hd = np.array([('Hand' in d_ or 'Finger' in d_) for d_ in _dom]); _ht = (_F['mat'][_t8[:, 0]] == 0) & _hd[_t8].all(1)
    _u = _F['uv'][_t8[_ht].ravel()]; _im = cv2.imread('/home/claude/holdem-night/client/avatars/Female_Adult_08/body_color.jpg'); _H, _W = _im.shape[:2]
    _ref = np.median(_im[((1 - _u[:, 1]) * _H).astype(int).clip(0, _H - 1), (_u[:, 0] * _W).astype(int).clip(0, _W - 1)], 0)
    _bc = np.array(json.load(open(f'{D}/skin.json'))['skin_bgr']) * 0.93  # 얼굴 피부색(BGR)보다 조금 어둡게: 옷 밑 몸 텍스처는 옷이 묻어 있을 수 있음
    meta['handTint'] = [round(float((_bc[2 - i] / max(_ref[2 - i], 1)) ** 2.2), 3) for i in range(3)]  # RGB
json.dump(meta, open(f'{PACK}/d{n}/dealer.json', 'w'), ensure_ascii=False)
tot = sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT))
print('묶음', OUT, '크기 %.1f MB' % (tot / 1e6), [ (l['name'], l['count'], l['tris']) for l in layers])
