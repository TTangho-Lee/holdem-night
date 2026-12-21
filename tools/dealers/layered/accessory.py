# 머리 장식(모자·베레모·머리띠 등): 사진들의 "장식" 칸(5)이 모두 겹치는 공간(시각 외피)에서 머리 속을 뺀 덩어리 → 메시
# 텍스처는 사진에서 장식 칸 색을 구움.  python3 accessory.py <n> → d<n>/acc.npz (P, I, UV), d<n>/tex_acc.png
import sys, numpy as np, cv2, trimesh, xatlas
sys.argv = sys.argv[:2]
exec(open('/home/user/ly/hairbase.py').read())
from scipy.ndimage import gaussian_filter, label, binary_closing
from scipy.spatial import cKDTree
from skimage import measure
VX = 0.35; cz = hc[2]
import json
A = {'name': 'hat', 'cls': [5], 'views': ['front', 'side', 'back'], 'ymin': -14, 'zmax': 99, 'round': 1}
try: A.update(json.load(open(f'{D}/acc.json')).get('hull', {}))
except FileNotFoundError: pass
xs3 = np.arange(-24, 24, VX); ys3 = np.arange(eye_y + A['ymin'], top_y + 26, VX); zs3 = np.arange(cz - 20, cz + 18, VX)
X, Y, Z = np.meshgrid(xs3, ys3, zs3, indexing='ij'); Pg = np.stack([X, Y, Z], -1).reshape(-1, 3)
occ = np.ones(len(Pg), bool); nview = np.zeros(len(Pg), int)
for v in A['views']:
    if v == 'face': q, _ = face_proj(Pg); c = fcls
    else: q, _ = cams[v].proj(Pg); c = cls[v]
    H, W = c.shape; ins = (q[:, 0] >= 0) & (q[:, 0] < W - 1) & (q[:, 1] >= 0) & (q[:, 1] < H - 1)
    if v == 'face': ins &= Pg[:, 1] > eye_y - 6  # 얼굴 사진은 위쪽만 믿음
    xi = np.clip(np.round(q[:, 0]).astype(int), 0, W - 1); yi = np.clip(np.round(q[:, 1]).astype(int), 0, H - 1)
    c5 = cv2.dilate(np.isin(c, A['cls']).astype(np.uint8), np.ones((3, 3), np.uint8))
    occ &= ~ins | (c5[yi, xi] > 0); nview += ins
occ &= nview >= 2
occ &= (Pg[:, 2] < cz + A['zmax']) & (Pg[:, 1] < eye_y + A.get('ymax', 99)) & (np.abs(Pg[:, 0]) < A.get('xmax', 99))
# 머리 속(겉면 + 0.3cm 안쪽)과 귀 아래는 뺌
pts_, fid = trimesh.sample.sample_surface_even(headm, 200000, seed=2); nr_ = headm.face_normals[fid]; tr = cKDTree(pts_)
d_, i_ = tr.query(Pg); sd = ((Pg - pts_[i_]) * nr_[i_]).sum(1)
occ &= sd > A.get('sd', 0.25)
occ = occ.reshape(X.shape)
# 높이마다 단면을 둥글게: 차지한 x·z 범위에 내접하는 초타원 안만
XX, ZZ = np.meshgrid(xs3, zs3, indexing='ij')
for j in (range(occ.shape[1]) if A['round'] else []):
    sl = occ[:, j, :]
    if sl.sum() < 4: continue
    xi_, zi_ = np.where(sl); x0, x1 = xs3[xi_].min(), xs3[xi_].max(); z0, z1 = zs3[zi_].min(), zs3[zi_].max()
    cx_, cz_ = (x0 + x1) / 2, (z0 + z1) / 2; ax_, az_ = max((x1 - x0) / 2, VX), max((z1 - z0) / 2, VX)
    sl &= (np.abs(XX - cx_) / ax_) ** 2.3 + (np.abs(ZZ - cz_) / az_) ** 2.3 <= 1.05
    occ[:, j, :] = sl
lab, nl = label(occ)
if nl == 0: raise SystemExit('장식 없음')
sizes = np.bincount(lab.ravel())[1:]; keep = np.argsort(-sizes)[:3]; keep = [k_ for k_ in keep if sizes[k_] > max(300, sizes.max() * 0.3)]
occ = np.isin(lab, [k_ + 1 for k_ in keep])
print('장식 덩어리', [int(sizes[k_]) for k_ in keep], '부피 cm3', round(occ.sum() * VX ** 3, 1))
f = gaussian_filter(occ.astype(np.float32), 1.0)
vv, ff, _, _ = measure.marching_cubes(np.pad(f, 2), 0.5)
vv = (vv - 2) * VX + np.array([xs3[0], ys3[0], zs3[0]])
m = trimesh.Trimesh(vv, ff[:, ::-1], process=True)
trimesh.smoothing.filter_taubin(m, iterations=12)
m = m.simplify_quadric_decimation(face_count=min(6000, len(m.faces))) if hasattr(m, 'simplify_quadric_decimation') and len(m.faces) > 6000 else m
# 겉면이 바깥을 보게
if m.volume < 0: m.invert()
P = np.asarray(m.vertices, float); I = np.asarray(m.faces)
vmap, I2, UV = xatlas.parametrize(P, I)
P = P[vmap]; I = I2
print('장식 메시 점', len(P), '삼각형', len(I))
views = [bake.View('face', face_proj, cR @ np.array([0, 0, 1.0]), fimg, fcls, A['cls'], weight=4.0, power=2.0, erode=3)]
for v in ('front', 'side', 'back'):
    views.append(bake.View(v, cams[v].proj, cams[v].vdir, imgs[v], cls[v], A['cls'], weight=1.0, power=2.0, erode=1))
col, w, cov = bake.bake(views, P, I, UV, 1024, match=False)
col = bake.fill(col, w > 1e-4)
cv2.imwrite(f"{D}/tex_acc_{A['name']}.png", np.clip(col, 0, 255).astype(np.uint8))
np.savez(f"{D}/acc_{A['name']}.npz", P=P, I=I, UV=UV)
