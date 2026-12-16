# clean the baked photo texture for the realistic body: smooth skin tone (keep fine detail + face features), clean dress, scalp hair
import sys; sys.path.insert(0, '/home/user/rt'); import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
D = sys.argv[1] if len(sys.argv) > 1 else 'd8'
b = np.load('bake_tex.npz'); c = np.load('cls.npz'); m = np.load('mhbody.npz'); w = np.load('fit1w.npz'); f2 = np.load('fit2.npz')
V, T = m['V'], m['T']; X, Y, tri, bary = b['X'], b['Y'], b['tri'], b['bary']
R = 2048; raw = np.asarray(Image.open(f'/home/user/dz/real/{D}_skin.png').convert('RGB')).astype(np.float32) / 255
cov = np.zeros((R, R), bool); cov[Y, X] = True
def tex(vals):  # per-vertex value -> texel image
    out = np.zeros((R, R) + vals.shape[1:], np.float32); out[Y, X] = (vals[T[tri]] * (bary if vals.ndim == 1 else bary[:, :, None])).sum(1); return out
# --- face masks from landmarks (MH 3D landmark points moved like the face)
LMm, LMf, use = w['LMm'], w['LMf'], w['use']
lm = LMf  # after warp+shrink MH features sit on the F08 landmark positions
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
FEAT = {'brow': ([70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 300, 293, 334, 296, 336, 285, 295, 282, 283, 276], 0.55),
        'eye': ([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
                 226, 113, 225, 224, 223, 222, 221, 189, 446, 342, 445, 444, 443, 442, 441, 413, 110, 24, 23, 22, 26, 339, 254, 253, 252, 256], 0.45),
        'lip': ([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95], 0.35),
        'nose': ([64, 98, 97, 2, 326, 327, 294, 278, 48, 219, 439, 240, 460, 75, 305, 79, 309], 0.35)}
from scipy.spatial import cKDTree
fw = np.zeros(len(V))
for k, (ids, r) in FEAT.items():
    pts = lm[[i for i in ids if not np.isnan(lm[i]).any()]]
    dd, _ = cKDTree(pts).query(V); fw = np.maximum(fw, np.exp(-(np.maximum(dd - r * 0.5, 0) / r) ** 2))
fw[V[:, 1] < 140] = 0
ov = lm[OVAL]; from PIL import ImageDraw
mk = Image.new('L', (800, 800)); sc = lambda p: [((x + 20) * 20, (180 - y) * 20) for x, y in p]
ImageDraw.Draw(mk).polygon(sc(ov[:, :2]), fill=1); mk = np.asarray(mk)
q = np.array(sc(V[:, :2])); qi = np.clip(q.astype(int), 0, 799)
inov = (mk[qi[:, 1], qi[:, 0]] > 0) & (q >= 0).all(1) & (q < 800).all(1) & (V[:, 2] > ov[:, 2].min() - 0.5)
face = inov.astype(float)
cloth = np.clip(c['cloth'] * 1.6 - 0.3, 0, 1); hair = np.clip(c['hair'] * 1.6 - 0.3, 0, 1) * (1 - face)
FW, CL, HR, FC = tex(fw), tex(cloth), tex(hair), tex(face)
# dress/shoe outline from the game's current (stylized) body texture: crisp straps and neckline
st = np.full((R, R, 3), -1.0, np.float32); st[Y, X] = b['sty'] / 255
isb = st[..., 0] >= 0
red = isb & (st[..., 0] > 0.3) & (st[..., 0] > st[..., 1] * 1.7)
dark = isb & (st.max(-1) < 0.22)
CL = np.where(isb, gaussian_filter(red.astype(np.float32), 1.0), CL * 0)
SH = np.where(isb, gaussian_filter(dark.astype(np.float32), 1.0), 0)
SK = np.clip(1 - CL - HR - SH, 0, 1) * cov
def mblur(img, mask, s):
    num = gaussian_filter(img * mask[..., None], (s, s, 0)); den = gaussian_filter(mask, s)
    return num / np.maximum(den, 1e-4)[..., None], den
# skin: tone = global face-skin median, varied by heavy low-frequency of the photo; plus clipped fine detail
skm = (SK > 0.9) & (FW < 0.05)
tone_face = np.median(raw[skm & (FC > 0.5)], 0); print('face tone', tone_face * 255)
low, _ = mblur(raw, (SK > 0.9).astype(np.float32), 60)
lowl = low / np.maximum(low.mean(-1, keepdims=True), 1e-4) * tone_face.mean()
base = 0.65 * tone_face + 0.35 * lowl
hp = raw - gaussian_filter(raw, (2.5, 2.5, 0)); hp = np.clip(hp.mean(-1, keepdims=True), -0.035, 0.035)
skin = base * (1 + hp * 1.6 * FC[..., None])
# subtle warmth: cheeks/lips area keep photo colour via features
out = skin
# features (face only): photo colour, brought to the new tone by matching the local skin around them
fmatch = raw * (tone_face / np.maximum(np.median(raw[(FC > 0.5) & skm], 0), 1e-4))
out = out * (1 - FW[..., None]) + fmatch * FW[..., None]
# dress: photo colour; skin-coloured specks inside replaced by the blurred dress colour
mx = raw.max(-1); mn = raw.min(-1); S = (mx - mn) / np.maximum(mx, 1e-4)
good = (CL > 0.5) & (S > 0.5) & (mx > 0.25)
clow, _ = mblur(raw, good.astype(np.float32), 12)
cl = np.where(((S > 0.5) & (mx > 0.25))[..., None], raw, np.where(isb[..., None], np.clip(st, 0, 1), clow))
out = out * (1 - CL[..., None]) + cl * CL[..., None]
# hair on the scalp: photo; near-black gaps filled
hok = (HR > 0.5) & (mx > 0.08)
hlow, _ = mblur(raw, hok.astype(np.float32), 8)
hr = np.where((mx > 0.08)[..., None], raw, hlow)
out = out * (1 - HR[..., None]) + hr * HR[..., None]
out = out * (1 - SH[..., None]) + np.clip(st, 0, 1) * SH[..., None]
_, (iy, ix) = distance_transform_edt(~cov, return_indices=True); out = out[iy, ix]
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(f'/home/user/dz/real/{D}_clean.png')
