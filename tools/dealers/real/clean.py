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
import os
FEAT = {'brow': ([70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 300, 293, 334, 296, 336, 285, 295, 282, 283, 276], 0.55),
        'eye': ([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
                 226, 113, 225, 224, 223, 222, 221, 189, 446, 342, 445, 444, 443, 442, 441, 413, 110, 24, 23, 22, 26, 339, 254, 253, 252, 256], 0.45),
        'lip': ([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95], 0.35),
        'nose': ([64, 98, 97, 2, 326, 327, 294, 278, 48, 219, 439, 240, 460, 75, 305, 79, 309], 0.35)}
from scipy.spatial import cKDTree
fw = np.zeros(len(V))
for k, (ids, r) in FEAT.items():
    r = float(os.environ.get('FEATR_' + k, r))  # FEATR_brow=0.85 처럼 특징 둘레 넓히기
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
CLOTH = os.environ.get('CLOTH', 'red')
if CLOTH == 'sty':  # 딜러마다 옷 색이 달라서: 그림체 몸 텍스처에서 손과 같은 피부색이 아닌 곳 = 옷·신발·장신구
    import cv2
    stc = np.clip(st, 0, 1)
    lab = cv2.cvtColor((stc * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    groups = list(f2['groups']); Wg = f2['Wg']
    HW = tex(sum(Wg[:, i] for i, g in enumerate(groups) if 'Hand' in str(g) or 'Finger' in str(g)))
    sk_lab = np.median(lab[isb & (HW > 0.8)], 0)
    dl = np.sqrt((((lab - sk_lab) * [0.5, 1, 1]) ** 2).sum(-1))
    skin_sty = isb & (dl < 12)
    CL = np.where(isb, gaussian_filter((isb & ~skin_sty).astype(np.float32), 1.0), 0)
    SH = np.zeros_like(CL)
    print('cloth texels', int((CL > 0.5).sum()), 'skin', sk_lab.round(1))
SK = np.clip(1 - CL - HR - SH, 0, 1) * cov
# 옷 덮인 점(점마다 0~1): dress.py 가 옷 밑 몸의 잔굴곡(가슴·배꼽·발가락 등)을 펴는 데 씀
_cv = np.zeros(len(V)); _cw = np.zeros(len(V)); _t = np.clip(CL + SH, 0, 1)[Y, X]
for k in range(3): np.add.at(_cv, T[tri, k], _t * bary[:, k]); np.add.at(_cw, T[tri, k], bary[:, k])
np.save('/home/user/rt/clothv.npy', _cv / np.maximum(_cw, 1e-9))
def mblur(img, mask, s):
    num = gaussian_filter(img * mask[..., None], (s, s, 0)); den = gaussian_filter(mask, s)
    return num / np.maximum(den, 1e-4)[..., None], den
# skin: tone = global face-skin median, varied by heavy low-frequency of the photo; plus clipped fine detail
skm = (SK > 0.9) & (FW < 0.05)
tone_face = np.median(raw[skm & (FC > 0.5)], 0); print('face tone', tone_face * 255)
lowm = SK > 0.9
if CLOTH == 'sty': lowm &= np.abs(raw - tone_face).sum(-1) < 0.25  # 몸 사진에 찍힌 머리카락·옷 자국은 피부 톤에서 뺌
low, _ = mblur(raw, lowm.astype(np.float32), 60)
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
if CLOTH == 'sty':  # 그림체의 깨끗한 옷 색 + 사진의 잔결(천 결·주름 무늬)만
    gl = raw.mean(-1); det = np.clip(gl / np.maximum(gaussian_filter(gl, 2.0), 1e-3), 0.75, 1.3)
    cl = np.where(isb[..., None], np.clip(np.clip(st, 0, 1) * det[..., None], 0, 1), clow)
out = out * (1 - CL[..., None]) + cl * CL[..., None]
# hair on the scalp: photo; near-black gaps filled
hok = (HR > 0.5) & (mx > 0.08)
hlow, _ = mblur(raw, hok.astype(np.float32), 8)
hr = np.where((mx > 0.08)[..., None], raw, hlow)
if CLOTH == 'sty':  # 머리카락 자리인데 피부색으로 구워진 곳(F08 이마·정수리 피부 칸) → 사진 머리색
    skinlike = np.abs(raw - tone_face).sum(-1) < 0.3
    hm_ok = (HR > 0.5) & ~skinlike & (mx > 0.05)
    if hm_ok.sum() > 100:
        hmed = np.median(raw[hm_ok], 0); hl2, _ = mblur(raw, hm_ok.astype(np.float32), 20)
        hl2 = np.where((_ > 0.05)[..., None], hl2, hmed)
        hr = np.where(skinlike[..., None], hl2, hr)
out = out * (1 - HR[..., None]) + hr * HR[..., None]
out = out * (1 - SH[..., None]) + np.clip(st, 0, 1) * SH[..., None]
_, (iy, ix) = distance_transform_edt(~cov, return_indices=True); out = out[iy, ix]
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(f'/home/user/dz/real/{D}_clean.png')
