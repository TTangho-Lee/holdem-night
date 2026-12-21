# 사진 3장(앞·옆·뒤)과 몸을 맞춤: 팔·다리 각도(자세), 그리고 보기마다 "자세 잡은 몸을 정사영한 2D → 사진 픽셀" 휘기(TPS)
# python3 views.py <n>  → /home/user/ly/d<n>/views.json
# 사진 좌표: 앞 = 화면 오른쪽이 +X(딜러 왼쪽), 옆 = 화면 왼쪽이 +Z(딜러 앞, 딜러 왼쪽 옆을 봄), 뒤 = 화면 왼쪽이 +X
import sys, os, json, numpy as np
sys.path.insert(0, '/home/user/ly')
from rig import Rig, rot_between
n = int(sys.argv[1]); IN = f'/home/user/dz/in/{n}'; OUT = f'/home/user/ly/d{n}'; os.makedirs(OUT, exist_ok=True)
R = Rig()
L = {v: np.array(json.load(open(f'{IN}/{v}_pose.json'))) for v in ('front', 'side', 'back')}
# MediaPipe 번호
NOSE, EYE_L, EYE_R, EAR_L, EAR_R, SH_L, SH_R, EL_L, EL_R, WR_L, WR_R, HIP_L, HIP_R, KN_L, KN_R, AN_L, AN_R, HEEL_L, HEEL_R, TOE_L, TOE_R = 0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32
def P2(v, i): return L[v][i, :2].copy()
# 보기 축: 3D → (화면 가로 u 오른쪽+, 세로 w 위+)
AX = {'front': lambda p: np.stack([p[..., 0], p[..., 1]], -1), 'side': lambda p: np.stack([-p[..., 2], p[..., 1]], -1), 'back': lambda p: np.stack([-p[..., 0], p[..., 1]], -1)}
def img(v, i):  # 사진 픽셀 → (u 오른쪽+, w 위+)
    q = P2(v, i); return np.array([q[0], -q[1]])
# ---- 팔·다리 각도: 앞(옆으로 벌림)과 옆(앞뒤로) 사진의 2D 각도를 합침
def seg_dir(a, b):
    f = img('front', b) - img('front', a); s = img('side', b) - img('side', a)
    tx = f[0] / max(-f[1], 1e-3); tz = -s[0] / max(-s[1], 1e-3)  # 옆: 화면 왼쪽(-u)이 +Z
    d = np.array([tx, -1.0, tz]); return d / np.linalg.norm(d)
def mirror_x(d): return d * np.array([-1, 1, 1])
rot = {}
W = R.pose({})
def bone_dir(W, a, b): return W[b][:3, 3] - W[a][:3, 3]
arms = {'L': (SH_L, EL_L, WR_L), 'R': (SH_R, EL_R, WR_R)}
# 옆 사진은 딜러 왼쪽을 보므로 앞뒤 기울기는 왼팔 것을 양쪽에 씀. 벌림(앞 사진)은 팔마다
for S, (sh, el, wr) in arms.items():
    sgn = 1 if S == 'L' else -1
    f_ua = img('front', el) - img('front', sh); f_fa = img('front', wr) - img('front', el)
    s_ua = img('side', EL_L) - img('side', SH_L); s_fa = img('side', WR_L) - img('side', EL_L)
    def d3(f, s):
        tx = f[0] / max(-f[1], 1e-3); tz = -s[0] / max(-s[1], 1e-3); d = np.array([tx, -1.0, tz]); return d / np.linalg.norm(d)
    ua, fa = d3(f_ua, s_ua), d3(f_fa, s_fa)
    W = R.pose(rot); cur = bone_dir(W, f'Bip01_{S}_UpperArm', f'Bip01_{S}_Forearm'); rot[f'Bip01_{S}_UpperArm'] = rot_between(cur, ua)
    W = R.pose(rot); cur = bone_dir(W, f'Bip01_{S}_Forearm', f'Bip01_{S}_Hand'); rot[f'Bip01_{S}_Forearm'] = rot_between(cur, fa)
legs = {'L': (HIP_L, KN_L, AN_L), 'R': (HIP_R, KN_R, AN_R)}
for S, (hp, kn, an) in legs.items():
    f_th = img('front', kn) - img('front', hp); f_ca = img('front', an) - img('front', kn)
    s_th = img('side', KN_L) - img('side', HIP_L); s_ca = img('side', AN_L) - img('side', KN_L)
    def d3(f, s):
        tx = f[0] / max(-f[1], 1e-3); tz = -s[0] / max(-s[1], 1e-3); d = np.array([tx, -1.0, tz]); return d / np.linalg.norm(d)
    W = R.pose(rot); cur = bone_dir(W, f'Bip01_{S}_Thigh', f'Bip01_{S}_Calf'); rot[f'Bip01_{S}_Thigh'] = rot_between(cur, d3(f_th, s_th))
    W = R.pose(rot); cur = bone_dir(W, f'Bip01_{S}_Calf', f'Bip01_{S}_Foot'); rot[f'Bip01_{S}_Calf'] = rot_between(cur, d3(f_ca, s_ca))
W = R.pose(rot)
J = lambda b: W['Bip01_' + b][:3, 3]
# 모델 쪽 대응점 (3D, 자세 잡은 몸)
MODEL = {SH_L: J('L_UpperArm'), SH_R: J('R_UpperArm'), EL_L: J('L_Forearm'), EL_R: J('R_Forearm'), WR_L: J('L_Hand'), WR_R: J('R_Hand'),
         HIP_L: J('L_Thigh') + [2.0, 4.0, 0], HIP_R: J('R_Thigh') + [-2.0, 4.0, 0], KN_L: J('L_Calf'), KN_R: J('R_Calf'), AN_L: J('L_Foot'), AN_R: J('R_Foot'),
         EYE_L: J('LEye'), EYE_R: J('REye'), NOSE: (J('LEye') + J('REye')) / 2 + [0, -4.5, 3.0],
         EAR_L: J('Head') + [7.2, 2.5, 1.0], EAR_R: J('Head') + [-7.2, 2.5, 1.0]}
USE = {'front': [NOSE, EYE_L, EYE_R, EAR_L, EAR_R, SH_L, SH_R, EL_L, EL_R, WR_L, WR_R, HIP_L, HIP_R, KN_L, KN_R, AN_L, AN_R],
       'side': [NOSE, EYE_L, EAR_L, SH_L, EL_L, WR_L, HIP_L, KN_L, AN_L],
       'back': [SH_L, SH_R, EL_L, EL_R, WR_L, WR_R, HIP_L, HIP_R, KN_L, KN_R, AN_L, AN_R]}
def similarity(A, B):  # B ≈ s A + t (2D, 회전 없음)
    ma, mb = A.mean(0), B.mean(0); s = ((A - ma) * (B - mb)).sum() / ((A - ma) ** 2).sum(); return s, mb - s * ma
out = {'rot': {k: v.tolist() for k, v in rot.items()}, 'views': {}}
import cv2
def top_px(v):  # 사진에서 사람(머리카락 포함) 맨 위 픽셀과 그 가로 위치
    c = cv2.imread(f'{IN}/{v}_cls.png', 0); m = c > 0; ys = np.where(m.any(1))[0]; y = ys.min() + 2; xs = np.where(m[y])[0]
    return np.array([xs.mean(), -float(y)])
A0 = np.array([AX['front'](MODEL[i]) for i in USE['front']]); B0 = np.array([img('front', i) for i in USE['front']])
s0, t0 = similarity(A0, B0); htop = (top_px('front')[1] - t0[1]) / s0  # 앞 사진 머리끝(머리카락 포함) 높이 cm
print('hair top height', round(htop, 1))
HT = np.array([0, htop, J('Head')[2] - 1.0])
for v, ids in USE.items():
    A = np.array([AX[v](MODEL[i]) for i in ids]); B = np.array([img(v, i) for i in ids])
    if v != 'front':
        tp = top_px(v); A = np.concatenate([A, AX[v](HT)[None]]); B = np.concatenate([B, tp[None]]); ids = ids + [-1]
    s, t = similarity(A, B)
    res = B - (s * A + t)
    out['views'][v] = {'ids': ids, 'model': A.tolist(), 'photo': B.tolist(), 's': float(s), 't': t.tolist(), 'size': [int(x) for x in (756, 1344)]}
    print(v, 'scale px/cm %.2f' % s, 'resid px', np.round(np.linalg.norm(res, axis=1)).astype(int).tolist())
json.dump(out, open(f'{OUT}/views.json', 'w'))
