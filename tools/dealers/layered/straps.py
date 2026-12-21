# 어깨끈(리본·가는 끈): 몸 겉면을 x = ±xs 평면으로 자른 선을 따라 윗옷 앞 가장자리 → 어깨 → 등 가장자리까지 띠
# 설정 d<n>/cloth.json "straps": [xs cm, 폭 cm] → d<n>/acc_straps.npz (P, I, UV, si, sw: 몸 뼈), tex_acc_straps.png
import sys, json, numpy as np, cv2, trimesh
sys.path.insert(0, '/home/user/ly')
import mhbody, common, photocam
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
cfg = json.load(open(f'{D}/cloth.json')); xs, ws = cfg['straps']
t = mhbody.topology(); T = t['T']
V0 = np.load(f'{D}/body.npz')['V']
import os
if os.path.exists(f'{D}/nipfix.npy'): V0 = V0 + np.load(f'{D}/nipfix.npy')
si, sw, names = mhbody.weights(); si = si.astype(int); wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
body = trimesh.Trimesh(Va, T, process=False)
ct = np.load(f'{D}/cloth_top.npz'); CP = ct['P']
from scipy.spatial import cKDTree
kd = cKDTree(Va)
Ps, Is, UVs, SI, SW = [], [], [], [], []
nv = 0
for sg in (1, -1):
    seg = trimesh.intersections.mesh_plane(body, [1, 0, 0], [sg * xs, 0, 0])
    pts = seg.reshape(-1, 3)
    near = np.abs(np.abs(CP[:, 0]) - xs) < 1.5
    yf = CP[near & (CP[:, 2] > 0), 1].max(); yb = CP[near & (CP[:, 2] < 0), 1].max() if (near & (CP[:, 2] < 0)).any() else yf
    ysh = pts[:, 1].max(); yc = min(yf, yb) - 6
    pts = pts[pts[:, 1] > yc]
    # 어깨 위 둘레: 바깥 겉면만 (팔 쪽 안쪽 단면 제외) → 각도마다 가장 먼 점
    ang = np.arctan2(pts[:, 2], pts[:, 1] - yc); r = np.hypot(pts[:, 2], pts[:, 1] - yc)
    A = np.linspace(ang.min(), ang.max(), 80); keep = []
    for a in A:
        m = np.abs(ang - a) < 0.03
        if m.any(): j = np.where(m)[0][np.argmax(r[m])]; keep.append(pts[j])
    C = np.array(keep); C = C[np.argsort(-np.arctan2(C[:, 2], C[:, 1] - yc))]  # 앞 → 뒤
    C = C[((C[:, 2] > 0) & (C[:, 1] > yf - 1.0)) | ((C[:, 2] <= 0) & (C[:, 1] > yb - 1.0))]
    if len(C) < 4: continue
    for _ in range(3): C[1:-1] = 0.5 * C[1:-1] + 0.25 * (C[:-2] + C[2:])
    cp, _, tid = trimesh.proximity.closest_point(body, C); C = cp + body.face_normals[tid] * 0.45
    L = len(C); xdir = np.array([1.0, 0, 0])
    V = np.concatenate([C - xdir * ws / 2, C + xdir * ws / 2]); arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))])
    UV = np.concatenate([np.stack([np.zeros(L), arc / arc[-1]], 1), np.stack([np.ones(L), arc / arc[-1]], 1)])
    a0 = np.arange(L - 1)
    I = np.concatenate([np.stack([a0, a0 + L, a0 + 1], 1), np.stack([a0 + 1, a0 + L, a0 + L + 1], 1)]) + nv
    _, j = kd.query(V); Ps.append(V); Is.append(I); UVs.append(UV); SI.append(si[j]); SW.append(sw[j]); nv += len(V)
    print('끈', sg, '점', L, '길이 cm', round(arc[-1], 1), '앞 y', round(yf, 1), '뒤 y', round(yb, 1))
P = np.concatenate(Ps); I = np.concatenate(Is); UV = np.concatenate(UVs)
# 색: 앞 사진에서 끈 자리(앞 가장자리 3cm 위) 색의 중앙값
R = common.rig(); cam = photocam.PhotoCam(n, 'front'); Wp = R.pose(cam.rot)
Pp = R.skin(Ps[0][:len(Ps[0]) // 2], SI[0][:len(Ps[0]) // 2], SW[0][:len(Ps[0]) // 2], Wp, names)
q, _ = cam.proj(Pp[: max(3, len(Pp) // 6)]); im = cv2.imread(f'{IN}/front.png')
col = np.median([im[int(y_) - 2:int(y_) + 3, int(x_) - 2:int(x_) + 3].reshape(-1, 3).mean(0) for x_, y_ in q], 0) if len(q) else np.array([200, 190, 230])
col = np.array(cfg.get('strap_col', col[::-1]))[::-1] if 'strap_col' in cfg else col
print('끈 색 BGR', col.round())
tex = np.ones((64, 64, 3)) * col; xx = np.linspace(-1, 1, 64)[None, :, None]
tex = tex * (0.9 + 0.15 * np.cos(xx * 1.4)) # 가운데 밝은 새틴 결
cv2.imwrite(f'{D}/tex_acc_straps.png', np.clip(tex, 0, 255).astype(np.uint8))
np.savez(f'{D}/acc_straps.npz', P=P.astype(np.float32), I=I, UV=UV.astype(np.float32), si=np.concatenate(SI), sw=np.concatenate(SW).astype(np.float32))
