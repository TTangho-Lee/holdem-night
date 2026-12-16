# Face shape fit in 3D: 3DDFA_V2 fits a 3D face model to the photo and to a front render of the base head (Female_Adult_08).
# The difference (photo face - base face), after lining the two up on the eyes and nose, is laid onto the base head's
# face vertices (dense: jaw width, cheeks, eye shape, nose, philtrum, lips, mouth opening), then stored as the same
# Gaussian RBF the game already reads (morph.json): disp(p) = sum_i w_i * exp(-|p-c_i|^2 / s^2), model geometry space.
# usage: morph3d.py <face photo> <out json> [identity gain] [expression gain] [2D morph json to add] [its weight]
import sys, json, numpy as np, cv2
from scipy.spatial import cKDTree
sys.argv, ARGS = sys.argv[:1], sys.argv[1:]
exec(open('/home/user/dz/tools/tddfa_np.py').read().split("if __name__")[0])
photo, out = ARGS[:2]; GAIN = float(ARGS[2]) if len(ARGS) > 2 else 1.0; EGAIN = float(ARGS[3]) if len(ARGS) > 3 else 0.6
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
def bbox(img):
    h, w = img.shape[:2]
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    if not r.face_landmarks: raise SystemExit('no face')
    L = np.array([[q.x * w, q.y * h] for q in r.face_landmarks[0]])
    return [L[:, 0].min(), L[:, 1].min() + 0.08 * (L[:, 1].max() - L[:, 1].min()), L[:, 0].max(), L[:, 1].max()]
def fit2(img):
    b = roi_bbox(bbox(img)); p = params(img, b); b = roi_lmk(recon(p, b, False)[:2]); return params(img, b), b
def canon(p, eg=1.0):
    return (U_ + WS @ p[12:52, None] + WE @ (p[52:62, None] * eg)).reshape(3, -1, order='F')
KV = KP[0::3] // 3   # 68 landmark vertex ids
R_img = cv2.imread('/home/user/dz/bk/f08_head_color.png'); S = R_img.shape[0]
cam = json.load(open('/home/user/dz/bk/f08_head.json'))['cam']; half = cam['half']; cx, cy = cam['center'][0], cam['center'][1] + 6
pf, bf = fit2(R_img); ps, _ = fit2(cv2.imread(photo))
Cf = canon(pf); Cs_id = canon(np.r_[pf[:12], ps[12:52], pf[52:62]]); Cs = canon(np.r_[pf[:12], ps[12:52], pf[52:62] + (ps[52:62] - pf[52:62]) * EGAIN])
# line the photo face up with the base face on eyes + nose (rotation, scale, shift) so only proportions remain
st = KV[np.r_[27:36, 36:48]]
A, B = Cs[:, st].T, Cf[:, st].T
ma, mb = A.mean(0), B.mean(0); U0, Sg, Vt = np.linalg.svd((B - mb).T @ (A - ma)); Rm = U0 @ Vt
if np.linalg.det(Rm) < 0: U0[:, -1] *= -1; Rm = U0 @ Vt
sc = Sg.sum() / ((A - ma) ** 2).sum()
Cs_al = (Rm @ (Cs.T - ma).T) * sc + mb[:, None]
d_can = (Cs_al - Cf) * GAIN
# base-face model space -> render px -> world cm (orthographic front render)
R_ = pf[:12].reshape(3, 4); Rp = R_[:, :3]
sx, sy, ex, ey = bf; kx, ky = (ex - sx) / 120, (ey - sy) / 120; kz = (kx + ky) / 2
cmpp = 2 * half / S
def to_px(C):  # like recon(), without the z shift
    v = Rp @ C + R_[:, 3:]; v[0] -= 1; v[2] -= 1; v[1] = 120 - v[1]
    return np.c_[v[0] * kx + sx, v[1] * ky + sy, v[2] * kz]
Pf = to_px(Cf)
W_f = np.c_[cx + (Pf[:, 0] - S / 2) * cmpp, cy - (Pf[:, 1] - S / 2) * cmpp, Pf[:, 2] * cmpp]
dpx = (Rp @ d_can) * np.array([[kx], [-ky], [kz]])
D_w = np.c_[dpx[0] * cmpp, -dpx[1] * cmpp, dpx[2] * cmpp]
# base mesh
H = json.load(open('/home/user/dz/bk/f08_headverts.json')); V = np.array(H['v']).reshape(-1, 6); P, N = V[:, :3], V[:, 3:]
front = N[:, 2] > 0.1
# depth: put the fitted surface on the mesh (match landmark depths, front-most vertex under each landmark)
pxv = (P[:, 0] - cx) / cmpp + S / 2; pyv = S / 2 - (P[:, 1] - cy) / cmpp
zs = []
for k in KV[np.r_[27:36, 36:48, 48:60]]:
    dd = (pxv - Pf[k, 0]) ** 2 + (pyv - Pf[k, 1]) ** 2; dd[~front] = 1e18
    near = np.argsort(dd)[:6]; zs.append(P[near, 2].max() - W_f[k, 2])
zsgn = 1.0
W_f[:, 2] += np.median(zs)
# z direction check: nose tip must stick out (if not, flip the fitted depth)
if W_f[KV[30], 2] < W_f[KV[0], 2]:
    zsgn = -1.0; W_f[:, 2] = -(W_f[:, 2] - np.median(zs)); D_w[:, 2] *= -1
    zs = []
    for k in KV[np.r_[27:36, 36:48, 48:60]]:
        dd = (pxv - Pf[k, 0]) ** 2 + (pyv - Pf[k, 1]) ** 2; dd[~front] = 1e18
        near = np.argsort(dd)[:6]; zs.append(P[near, 2].max() - W_f[k, 2])
    W_f[:, 2] += np.median(zs)
tree = cKDTree(W_f)
dist, idx = tree.query(P, k=4)
wk = 1 / (dist + 0.05); disp = (D_w[idx] * wk[..., None]).sum(1) / wk.sum(1)[:, None]
fade = np.clip((1.6 - dist[:, 0]) / 0.8, 0, 1) * np.clip((N[:, 2] + 0.15) / 0.3, 0, 1)
disp *= fade[:, None]
if len(ARGS) > 4:  # add the 2D landmark fit (morph.py: eye spacing, overall outline seen from the front)
    M2 = json.load(open(ARGS[4])); w2 = float(ARGS[5]) if len(ARGS) > 5 else 0.6
    gi = lambda a: np.c_[a[:, 0], a[:, 2], -a[:, 1]]   # geometry -> world
    c2 = gi(np.array(M2['c']).reshape(-1, 3)); W2 = gi(np.array(M2['w']).reshape(-1, 3))
    d2 = np.exp(-((P[:, None] - c2[None]) ** 2).sum(-1) / M2['s'] ** 2) @ W2
    disp = disp + w2 * d2; fade = np.maximum(fade, np.clip(np.linalg.norm(d2, axis=1) / 0.05, 0, 1) * (N[:, 2] > -0.1))
lim = 2.0; m = np.linalg.norm(disp, axis=1); disp *= np.minimum(1, lim / np.maximum(m, 1e-6))[:, None]
print(f'{photo}: z sign {zsgn:+.0f}, surface gap median {np.median(dist[fade > 0.5, 0]):.2f}cm, disp max {np.linalg.norm(disp, axis=1).max():.2f} mean(face) {np.linalg.norm(disp, axis=1)[fade > 0.5].mean():.2f}cm, jaw width change {(disp[np.argmax(P[:, 0] * (fade > .5)), 0] - disp[np.argmin(P[:, 0] + 1e3 * (fade <= .5)), 0]):+.2f}cm')
# controls: face vertices ~0.6 cm apart; anchors (zero) where the fitted face doesn't reach, ~1.4 cm apart
order = np.argsort(-fade)
C, Dc = [], []
for i in order:
    if fade[i] < 0.05: break
    if all(np.linalg.norm(P[i] - q) > 0.6 for q in C): C.append(P[i]); Dc.append(disp[i])
Z = []
for i in np.flatnonzero(fade == 0):
    if all(np.linalg.norm(P[i] - q) > 1.4 for q in Z): Z.append(P[i])
C, Dc, Z = np.array(C), np.array(Dc), np.array(Z)
Call = np.vstack([C, Z]); Dall = np.vstack([Dc, np.zeros((len(Z), 3))])
s = 0.9
K = np.exp(-((Call[:, None] - Call[None]) ** 2).sum(-1) / s ** 2)
Wt = np.linalg.solve(K + 0.03 * np.eye(len(Call)), Dall)
got = np.exp(-((P[:, None] - Call[None]) ** 2).sum(-1) / s ** 2) @ Wt
print(f'controls {len(C)} anchors {len(Z)}, rbf error mean {np.linalg.norm(got - disp, axis=1)[fade > 0.5].mean():.3f}cm')
g = lambda a: np.c_[a[:, 0], -a[:, 2], a[:, 1]]
json.dump({'s': s, 'c': np.round(g(Call), 3).ravel().tolist(), 'w': np.round(g(Wt), 4).ravel().tolist()}, open(out, 'w'))
np.save(out + '.disp.npy', disp)
