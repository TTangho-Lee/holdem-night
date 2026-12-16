# Face shape fit: move the base head's face vertices toward the photo's proportions (eye spacing, jaw, nose, lips).
# usage: morph.py <face photo> <out json> [gain]
# Output is a Gaussian RBF in the model's geometry space: disp(p) = sum_i w_i * exp(-|p-c_i|^2 / s^2)
import sys, json, numpy as np, cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
photo, out = sys.argv[1:3]; GAIN = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
MODEL = '/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=MODEL), num_faces=1))
def lm(img):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    if not r.face_landmarks: raise SystemExit('no face')
    h, w = img.shape[:2]; return np.array([[p.x * w, p.y * h, p.z * w] for p in r.face_landmarks[0]], np.float64)
R = cv2.imread('/home/user/dz/bk/f08_head_color.png'); S = R.shape[0]
cam = json.load(open('/home/user/dz/bk/f08_head.json'))['cam']; half = cam['half']; cx, cy = cam['center'][0], cam['center'][1] + 6
lr = lm(R); lp = lm(cv2.imread(photo))
OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
EYES = [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246, 263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466]
BROWS = [70,63,105,66,107,55,65,52,53,46, 300,293,334,296,336,285,295,282,283,276]
NOSE = [1,2,4,5,6,19,94,98,327,48,278,115,344,129,358,64,294,168,197,195]
LIPS = [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185, 78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191]
CHEEK = [50,280,205,425,123,352,147,376,213,433,192,416,187,411,207,427,214,434]
IDX = sorted(set(OVAL + EYES + BROWS + NOSE + LIPS + CHEEK))
A, B = lr[IDX, :2], lp[IDX, :2]
# similarity photo -> render (Umeyama)
ma, mb = A.mean(0), B.mean(0); A0, B0 = A - ma, B - mb
U, Sg, Vt = np.linalg.svd(B0.T @ A0); Rm = (U @ Vt).T
if np.linalg.det(Rm) < 0: Vt[-1] *= -1; Rm = (U @ Vt).T
sc = Sg.sum() / (B0 ** 2).sum()
Bal = (B0 @ Rm.T) * sc + ma
dpx = (Bal - A) * GAIN
cmpp = 2 * half / S
d = np.c_[dpx[:, 0] * cmpp, -dpx[:, 1] * cmpp]  # world x, y (cm)
# depth: mediapipe z (relative), same similarity scale, only for nose tip / chin / lips protrusion, half weight
zr = lr[IDX, 2]; zp = lp[IDX, 2] * sc
zr -= zr.mean(); zp -= zp.mean()
dz = -(zp - zr) * cmpp * 0.5 * GAIN
# 3D controls on the mesh
H = json.load(open('/home/user/dz/bk/f08_headverts.json')); V = np.array(H['v']).reshape(-1, 6); P, N = V[:, :3], V[:, 3:]
px = (P[:, 0] - cx) / half * S / 2 + S / 2; py = S / 2 - (P[:, 1] - cy) / half * S / 2
front = N[:, 2] > 0.15
C = []
for (x, y) in A:
    dd = (px - x) ** 2 + (py - y) ** 2; dd[~front] = 1e18
    near = np.argsort(dd)[:6]; k = near[np.argmax(P[near, 2])]
    C.append([cx + (x - S / 2) / (S / 2) * half, cy - (y - S / 2) / (S / 2) * half, P[k, 2]])
C = np.array(C); D = np.c_[d, dz]
# zero anchors: head vertices away from the face (outside the oval grown 25%, or facing away), thinned to ~1.4 cm
ov = lr[OVAL, :2]; cen = ov.mean(0)
poly = (cen + (ov - cen) * 1.25).astype(np.float32)
inside = np.array([cv2.pointPolygonTest(poly, (float(a), float(b)), False) >= 0 for a, b in zip(px, py)])
cand = np.flatnonzero(~inside | (N[:, 2] < -0.1))
Z = []
for i in cand:
    if all(np.linalg.norm(P[i] - q) > 1.4 for q in Z): Z.append(P[i])
Z = np.array(Z)
Call = np.vstack([C, Z]); Dall = np.vstack([D, np.zeros((len(Z), 3))])
s = 1.3
K = np.exp(-((Call[:, None] - Call[None]) ** 2).sum(-1) / s ** 2)
W = np.linalg.solve(K + 0.08 * np.eye(len(Call)), Dall)
dispV = np.exp(-((P[:, None] - Call[None]) ** 2).sum(-1) / s ** 2) @ W
mag = np.linalg.norm(dispV, axis=1)
print(f'{photo}: scale {sc:.3f} controls {len(C)} anchors {len(Z)} landmark d max {np.abs(D).max():.2f}cm mean {np.linalg.norm(D,axis=1).mean():.2f} vert disp max {mag.max():.2f} mean(face) {mag[mag>0.02].mean():.2f}')
# world -> geometry: world = (gx, gz, -gy)  =>  g = (wx, -wz, wy)
g = lambda a: np.c_[a[:, 0], -a[:, 2], a[:, 1]]
json.dump({'s': s, 'c': np.round(g(Call), 3).ravel().tolist(), 'w': np.round(g(W), 4).ravel().tolist()}, open(out, 'w'))
