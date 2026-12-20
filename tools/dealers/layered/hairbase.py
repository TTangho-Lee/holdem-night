# 머리카락 카드: 사진 머리 윤곽(앞·옆·뒤 + 얼굴 사진)으로 만든 "머리 장막 고리"와 두피를 따라 흐르는 가닥.
# 좌표: 목 조정한 바인드 좌표(cm). 결과는 d<n>/hair.npz (P, UV, I, col, 뼈 가중치용 높이), 게임에 넣을 때 목 조정을 되돌림
# 모양 설정: d<n>/style.json {"part": x(cm, 가르마 위치, 0=가운데), "wave": [진폭cm, 파장cm], "bangs": 0/1, "style": "down"|"bun", "layers": 4}
# hairbase: hairshell/hair_cards 공통 준비
import sys, json, numpy as np, cv2, trimesh
sys.path.insert(0, '/home/user/ly')
import mhbody, photocam, common, bake
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
rng = np.random.default_rng(n * 7 + 1)
st = {'part': 0.0, 'wave': [0.0, 6.0], 'bangs': 0, 'style': 'down', 'layers': 4, 'card_w': 1.6, 'puff': 0.6}
try: st.update(json.load(open(f'{D}/style.json')))
except FileNotFoundError: pass
t = mhbody.topology(); T = t['T']
V0 = np.load(f'{D}/body.npz')['V']; si, sw, names = mhbody.weights(); si = si.astype(int)
wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
R = common.rig()
armw = (sw * np.isin(si, [names.index(x) for x in names if any(a in x for a in ('UpperArm', 'Forearm', 'Hand', 'Finger'))])).sum(1)
# 충돌 몸: 팔 뺀 몸통·목·머리
bodyT = T[(armw[T] < 0.5).all(1)]
coll = trimesh.Trimesh(Va, bodyT, process=False)
headT = T[(wh[T] > 0.5).all(1)]
headm = trimesh.Trimesh(Va, headT, process=False)
Hv = Va[np.unique(headT)]
hc = np.array([0.0, 0.0, (Hv[:, 2].max() + Hv[:, 2].min()) / 2])  # 머리 세로축 (x=0, z=hc)
eye_y = (R.bind['Bip01_LEye'][1, 3] + Va[0, 1] * 0)  # 바인드 눈 높이 + 목 조정
eye_y = common.neck_adjust(R.bind['Bip01_LEye'][:3, 3][None], np.ones(1), k, s)[0, 1]
top_y = Hv[:, 1].max()
print('head axis z %.1f, eye y %.1f, top %.1f' % (hc[2], eye_y, top_y))
# ---- 사진 보기와 머리카락 칸
cams = {v: photocam.PhotoCam(n, v) for v in ('front', 'side', 'back')}
cls = {v: cv2.imread(f'{IN}/{v}_cls.png', 0) for v in cams}
imgs = {v: cv2.imread(f'{IN}/{v}.png') for v in cams}
cam = np.load(f'{D}/ph_cam.npz'); cs, cR, ct = cam['s'], cam['R'], cam['t']
Jh = R.bind['Bip01_Head'][:3, 3]; Jn = R.bind['Bip01_Neck'][:3, 3]; shift = (Jn + k * (Jh - Jn)) - Jh
def face_proj(p):
    L = ((p - shift - ct) @ cR) / cs; return np.stack([L[:, 0], -L[:, 1]], 1), -L[:, 2] * cs
fimg = cv2.imread(f'{IN}/face.png'); fcls = cv2.imread(f'{IN}/face_cls.png', 0)
def mask_at(v, p, what='hair'):
    if v == 'face': q, _ = face_proj(p); c = fcls
    else: q, _ = cams[v].proj(p); c = cls[v]
    H, W = c.shape; x = np.clip(np.round(q[:, 0]).astype(int), 0, W - 1); y = np.clip(np.round(q[:, 1]).astype(int), 0, H - 1)
    inside = (q[:, 0] >= 0) & (q[:, 0] < W) & (q[:, 1] >= 0) & (q[:, 1] < H)
    val = c[y, x]
    if what == 'hair': return (val == 1) & inside, inside
    return (val > 0) & inside, inside
# ---- 높이별 머리카락 범위 (앞·뒤 사진: x, 옆 사진: z), 얼굴 사진이 보이는 높이는 얼굴 사진의 x 범위도 합침
ys = np.arange(top_y + 3, 60, -0.5)
xs = np.arange(-45, 45, 0.2); zs = np.arange(-45, 35, 0.2)
ext = []
for y in ys:
    e = {}
    xl, xr = [], []
    for v in ('front', 'back'):
        h, _ = mask_at(v, np.stack([xs, np.full_like(xs, y), np.zeros_like(xs)], 1))
        if h.any(): xl.append(xs[h].min()); xr.append(xs[h].max())
    hf, inf = mask_at('face', np.stack([xs, np.full_like(xs, y), np.full_like(xs, hc[2])], 1))
    if inf.any() and hf.any(): xl.append(xs[hf].min()); xr.append(xs[hf].max())
    h, _ = mask_at('side', np.stack([np.zeros_like(zs), np.full_like(zs, y), zs], 1))
    zf = zs[h].max() if h.any() else None; zb = zs[h].min() if h.any() else None
    ext.append((min(xl) if xl else None, max(xr) if xr else None, zb, zf))
