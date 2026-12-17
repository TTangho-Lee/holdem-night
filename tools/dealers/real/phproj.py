# 사진 얼굴을 새 얼굴 모양(fit2_ph)에 정면에서 직접 투영해 굽기 (가까운 점 옮기기보다 눈썹·눈매·입술이 또렷함)
# 사진의 큰 명암(그림자)은 빼고 잔결·색만 가져와 clean.py 결과의 피부 톤 위에 얹음
# python3 phproj.py <얼굴 사진> <cam npz> <모양 npz> <clean png> <out png>
import sys; sys.path.insert(0, '/home/user/rt')
import numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
from scipy.ndimage import gaussian_filter, distance_transform_edt
photo, camf, geof, cleanf, outf = sys.argv[1:6]
R_ = 2048
C = np.load(camf); s, Rm, t = float(C['s']), C['R'], C['t']
b = np.load('/home/user/rt/bake_tex.npz'); m = np.load('/home/user/rt/mhbody.npz')
X, Y, tri, bary = b['X'], b['Y'], b['tri'], b['bary']; T = m['T']
V = np.load(geof)['V']
# 텍셀 위치·법선 (사진 모양)
fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); N = np.zeros_like(V)
for k in range(3): np.add.at(N, T[:, k], fn)
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
P = (V[T[tri]] * bary[:, :, None]).sum(1); Nt = (N[T[tri]] * bary[:, :, None]).sum(1); Nt /= np.maximum(np.linalg.norm(Nt, axis=1, keepdims=True), 1e-9)
L = ((P - t) @ Rm) / s          # 사진 좌표 (x 픽셀, -y 픽셀, 앞쪽)
view = Rm @ np.array([0, 0, 1.0])  # 사진 카메라 쪽 방향 (F08 좌표)
facing = Nt @ view
u, v = L[:, 0], -L[:, 1]
im = cv2.imread(photo); H, W = im.shape[:2]
# 사진에서 얼굴 안쪽만: 얼굴 둘레(조금 안쪽), 머리카락 빼고, 눈 속(눈알 자리)은 빼고
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
lm = np.array([[q.x * W, q.y * H] for q in r.face_landmarks[0]])
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]; EYE_R = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]
mask = np.zeros((H, W), np.uint8); ov = lm[OVAL]; c0 = ov.mean(0)
cv2.fillPoly(mask, [np.round(c0 + (ov - c0) * 0.97).astype(np.int32)], 255)
for e in (EYE_L, EYE_R): cv2.fillPoly(mask, [np.round(lm[e]).astype(np.int32)], 0)
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/hair_segmenter.tflite'), output_confidence_masks=True))
hair = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB))).confidence_masks[-1].numpy_view() > 0.4
mask[cv2.dilate(hair.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0] = 0
# 눈썹 위(이마)에서 얼굴 피부색과 많이 다른 곳(모자·머리띠·앞머리 끝)은 뺌
lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
sk = np.median(np.concatenate([lab[int(y_) - 8:int(y_) + 8, int(x_) - 8:int(x_) + 8].reshape(-1, 3) for x_, y_ in lm[[50, 280, 101, 330]]]), 0)
ytop = lm[[70, 63, 105, 66, 107, 336, 296, 334, 293, 300], 1].min()
far = np.sqrt((((lab - sk) * [0.5, 1, 1]) ** 2).sum(-1)) > 22
far[int(ytop):] = False
mask[cv2.dilate(far.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0] = 0
mk = cv2.GaussianBlur(mask.astype(np.float32) / 255, (0, 0), W / 120)
# 사진 명암 빼기: 색마다 (사진 / 넓게 흐린 사진) = 잔결·눈썹·입술 색 비율
ph = im[..., ::-1].astype(np.float32) / 255
sig = W / 40
ok = mask > 0
num = gaussian_filter(ph * ok[..., None], (sig, sig, 0)); den = gaussian_filter(ok.astype(np.float32), sig)
low = num / np.maximum(den, 1e-4)[..., None]
ratio = np.clip(ph / np.maximum(low, 1e-3), 0.25, 1.6)
import os
CONTR = float(os.environ.get('CONTR', '1.0'))   # 눈매·눈썹·입술 같은 잔결 대비 키우기 (1 = 그대로)
if CONTR != 1.0: ratio = np.clip(ratio ** CONTR, 0.2, 1.8)
# 구조 명암: 사진의 큰 조명은 빼되, 눈두덩·콧대 옆·볼 외곽·입술 아래처럼 움푹한 곳의 어두움만 SHADE 만큼 남김
SHADE = float(os.environ.get('SHADE', '0'))
lum = ph.mean(-1)
nl = gaussian_filter(lum * ok, sig) / np.maximum(den, 1e-4)
num2 = gaussian_filter(lum * ok, W / 9); den2 = gaussian_filter(ok.astype(np.float32), W / 9)
broad = num2 / np.maximum(den2, 1e-4)
shade = np.clip(nl / np.maximum(broad, 1e-3), 0.55, 1.0) ** SHADE if SHADE > 0 else np.ones_like(lum)
def samp(img, u, v):
    img = img.reshape(img.shape[0], img.shape[1], -1); h, w = img.shape[:2]
    x = np.clip(u, 0, w - 1.001); y = np.clip(v, 0, h - 1.001); x0, y0 = x.astype(int), y.astype(int); fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    return img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy
inside = (u > 1) & (u < W - 2) & (v > 1) & (v < H - 2)
wgt = samp(mk, u, v)[:, 0] * np.clip((facing - 0.25) / 0.35, 0, 1) * inside
rat = samp(ratio, u, v)
clean = cv2.imread(cleanf)[..., ::-1].astype(np.float32) / 255
# 바탕 톤: clean 결과를 넓게 흐린 것 (눈썹·입술 같은 특징 자리도 주변 피부 톤으로)
skin_low = cv2.GaussianBlur(clean, (0, 0), 6)
cur = clean[Y, X]
new = np.clip(skin_low[Y, X] * rat * samp(shade, u, v), 0, 1)
out = clean.copy()
out[Y, X] = cur * (1 - wgt[:, None]) + new * wgt[:, None]
# 피부 색 비율(밝기는 그대로)을 사진 뺨·이마 색에 맞춤: 몸까지 텍스처 전체에 같은 비율
cheek = []
for k in (50, 280, 101, 330, 151):
    x_, y_ = lm[k].astype(int); cheek.append(ph[y_ - 8:y_ + 8, x_ - 8:x_ + 8].reshape(-1, 3))
pc = np.median(np.concatenate(cheek), 0)
fs = out[Y, X][(b['mat'] == 1) & (wgt > 0.5)]; fs = fs[fs.mean(1) > 0.35]; cc = np.median(fs, 0)
g = np.clip((pc / pc.mean()) / (cc / cc.mean()), 0.9, 1.12); print('tint', g.round(3))
out = out * g
cv2.imwrite(outf, (np.clip(out, 0, 1)[..., ::-1] * 255).astype(np.uint8))
print('projected texels', int((wgt > 0.5).sum()))
