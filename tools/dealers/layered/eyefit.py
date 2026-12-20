# 눈알 자리 맞춤: F08 눈알(뼈 Bip01_L/REye)을 새 얼굴의 눈 구멍(눈꺼풀 가장자리)에 맞게 옮길 양을 구함
# 눈꺼풀 가장자리 가운데(x, y)에 눈동자 가운데가 오고, 눈알 앞끝이 가장자리 평균 깊이보다 depth cm 뒤에 오게.
# python3 eyefit.py <n> → d<n>/eye.json {"L": [dx,dy,dz], "R": [...]}  (머리 뼈 기준 로컬, 묶지 않은 바인드 좌표 cm)
import sys, json, numpy as np
sys.path.insert(0, '/home/user/ly')
import mhbody, parts as _parts, f08parts, common
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'
cfg = {'depth': 0.15, 'dy': 0.0}
try: cfg.update(json.load(open(f'{D}/eye_cfg.json')))
except FileNotFoundError: pass
t = mhbody.topology(); T = t['T']
V0 = np.load(f'{D}/body.npz')['V']
tl = _parts.islands(); hv_ = set(T[tl == 0].ravel())
F = f08parts.F8(); te = f08parts.tris('eye'); P8 = F['P'].astype(float); ev = np.unique(te)
R = common.rig(); Rh = R.bind['Bip01_Head'][:3, :3]
out = {}
for isl in (3, 6):
    rim = np.array(sorted(hv_ & set(T[tl == isl].ravel())))
    side = 'L' if V0[rim, 0].mean() > 0 else 'R'
    rc = V0[rim].mean(0); Q = V0[rim]; near = np.abs(Q[:, 0] - rc[0]) < 0.45
    rc = np.array([rc[0], (Q[near, 1].max() + Q[near, 1].min()) / 2 + 0.05, Q[near, 2].mean()])  # 눈 구멍 가운데 높이, 위·아래 눈꺼풀 가장자리 깊이
    E = P8[ev][(P8[ev, 0] > 0) == (side == 'L')]
    apex = E[np.argmax(E[:, 2])]
    # 눈동자 가운데: 앞쪽 끝 근처 점들의 x·y 평균
    front = E[E[:, 2] > apex[2] - 0.25]; pc = front.mean(0)
    dv = np.array([rc[0] - pc[0], rc[1] - pc[1] + cfg['dy'], (rc[2] - cfg['depth']) - apex[2]])
    out[side] = dv.round(3).tolist()  # 바인드(모델) 좌표 cm, 게임이 뼈 로컬로 바꿈
    print(side, '눈꺼풀 가운데', rc.round(2), '눈동자', pc.round(2), '앞끝 z', round(apex[2], 2), '옮김', dv.round(2))
json.dump(out, open(f'{D}/eye.json', 'w'))
