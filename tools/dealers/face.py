# Project a front face photo onto a Rocketbox head texture.
# usage: face.py <photo> <bake prefix (front render+uv)> <head_color.png in> <out.png> [opts json]
import sys, json, numpy as np, cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
photo, pre, texin, out = sys.argv[1:5]
O = json.loads(sys.argv[5]) if len(sys.argv) > 5 else {}
MODEL = '/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=MODEL), num_faces=1))
def lm(img):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    if not r.face_landmarks: raise SystemExit('no face in image')
    h, w = img.shape[:2]
    return np.array([[p.x * w, p.y * h] for p in r.face_landmarks[0]], np.float32)
P = cv2.imread(photo); Rimg = cv2.imread(pre + '_color.png')
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/hair_segmenter.tflite'), output_confidence_masks=True))
_r = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(P, cv2.COLOR_BGR2RGB)))
HAIR = _r.confidence_masks[-1].numpy_view().astype(np.float32)
HAIR = cv2.dilate((HAIR > 0.3).astype(np.float32), np.ones((9, 9), np.uint8))
HAIR = cv2.GaussianBlur(HAIR, (21, 21), 6)
P4 = np.dstack([P.astype(np.float32), HAIR * 255])
S = Rimg.shape[0]
UV = np.fromfile(pre + '_uv.f32', np.float32).reshape(S, S, 4)[::-1]
lp, lr = lm(P), lm(Rimg)
# face oval indices (MediaPipe)
OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
# piecewise affine photo -> render frame (Delaunay on render landmarks)
from scipy.spatial import Delaunay
tris = Delaunay(lr).simplices.tolist()
W = np.zeros_like(Rimg); Wm = np.zeros(Rimg.shape[:2], np.uint8); WH = np.zeros(Rimg.shape[:2], np.float32)
for a, b, c in tris:
    src = np.float32([lp[a], lp[b], lp[c]]); dst = np.float32([lr[a], lr[b], lr[c]])
    x, y, w, h = cv2.boundingRect(dst)
    if w <= 0 or h <= 0: continue
    M = cv2.getAffineTransform(src, np.float32(dst - [x, y]))
    patch4 = cv2.warpAffine(P4, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT); patch = patch4[..., :3].astype(np.uint8); hp = patch4[..., 3] / 255
    m = np.zeros((h, w), np.uint8); cv2.fillConvexPoly(m, np.int32(dst - [x, y]), 1)
    x0, y0 = max(x, 0), max(y, 0); x1, y1 = min(x + w, S), min(y + h, S)
    if x1 <= x0 or y1 <= y0: continue
    mm = m[y0 - y:y1 - y, x0 - x:x1 - x].astype(bool)
    W[y0:y1, x0:x1][mm] = patch[y0 - y:y1 - y, x0 - x:x1 - x][mm]; Wm[y0:y1, x0:x1][mm] = 1; WH[y0:y1, x0:x1][mm] = hp[y0 - y:y1 - y, x0 - x:x1 - x][mm]
# mask: face oval shrunk a little, feathered
mask = np.zeros((S, S), np.float32)
oval = lr[OVAL].copy(); cen = oval.mean(0); oval = cen + (oval - cen) * O.get('shrink', 0.94)
cv2.fillPoly(mask, [np.int32(oval)], 1.0)
fe = int(S * O.get('feather', 0.025)) | 1
mask = cv2.GaussianBlur(mask, (fe * 4 + 1, fe * 4 + 1), fe) * Wm * (1 - np.clip(WH, 0, 1))
nzf = np.clip((UV[..., 2] - 0.25) / 0.3, 0, 1)  # fade out where the surface turns away from the camera
mask *= nzf
cv2.imwrite(out + '_warp.jpg', (W * mask[..., None] + Rimg * (1 - mask[..., None])).astype(np.uint8))
# splat render pixels into texture space
T = cv2.imread(texin); TS = T.shape[0]
valid = (UV[..., 3] > 0.9) & (UV[..., 2] > O.get('minNz', 0.2)) & (mask > 0.001)
u, v = UV[..., 0], UV[..., 1]
# skip eyeball island (bottom-left of the head atlas)
ex = O.get('eyeIsland', [0.0, 0.0, 0.36, 0.17])
valid &= ~((u > ex[0]) & (v > ex[1]) & (u < ex[2]) & (v < ex[3]))
ys, xs = np.nonzero(valid)
tx = np.clip((u[ys, xs] * TS).astype(int), 0, TS - 1); ty = np.clip(((1 - v[ys, xs]) * TS).astype(int), 0, TS - 1)
acc = np.zeros((TS, TS, 3), np.float64); wacc = np.zeros((TS, TS), np.float64); macc = np.zeros((TS, TS), np.float64)
np.add.at(acc, (ty, tx), W[ys, xs].astype(np.float64)); np.add.at(wacc, (ty, tx), 1.0); np.add.at(macc, (ty, tx), mask[ys, xs])
# fill holes by normalized convolution (push-pull lite)
def fill(a, w, k):
    a2 = cv2.GaussianBlur(a, (k, k), 0); w2 = cv2.GaussianBlur(w, (k, k), 0)
    return a2, w2
col = np.zeros_like(acc); have = wacc > 0
col[have] = acc[have] / wacc[have][:, None]
mk = np.zeros((TS, TS), np.float64); mk[have] = macc[have] / wacc[have]
for k in (5, 11, 21):
    a2 = cv2.GaussianBlur(col * have[..., None], (k, k), 0); w2 = cv2.GaussianBlur(have.astype(np.float64), (k, k), 0)
    m2 = cv2.GaussianBlur(mk * have, (k, k), 0)
    hole = (~have) & (w2 > 0.2)
    col[hole] = a2[hole] / w2[hole][:, None]; mk[hole] = m2[hole] / w2[hole]; have = have | hole
mk = np.clip(mk, 0, 1)
mk = cv2.GaussianBlur(cv2.erode(mk, np.ones((7, 7), np.uint8)), (0, 0), 6)
np.save(out + '_mask.npy', mk.astype(np.float32))
cv2.imwrite(out + '_proj.png', col.astype(np.uint8))
# skin tone: move the rest of the head's skin to the photo's skin (Lab mean shift at cheek points)
CHEEK = [50, 280, 205, 425, 101, 330, 118, 347, 187, 411]
def lab(a): return cv2.cvtColor(np.clip(a, 0, 255).astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float64)
def patch(img, pts, r=int(S*0.01)):
    return np.concatenate([img[int(y)-r:int(y)+r, int(x)-r:int(x)+r].reshape(-1, 3) for x, y in pts])
sh = lab(patch(W, lr[CHEEK])).mean(0) - lab(patch(Rimg, lr[CHEEK])).mean(0)
sh *= O.get('skinK', 1.0)
json.dump({'labShift': sh.tolist()}, open(out + '_skin.json', 'w'))
TL = cv2.cvtColor(T, cv2.COLOR_BGR2LAB).astype(np.float64)
skin = (TL[..., 0] > 95) & (TL[..., 1] > 133) & (TL[..., 2] > 135)  # warm, not too dark (hair/eyes/mouth stay)
skin = cv2.GaussianBlur(skin.astype(np.float32), (9, 9), 3)
TL2 = TL + sh[None, None, :] * skin[..., None]
T = cv2.cvtColor(np.clip(TL2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
print('skin shift Lab', np.round(sh, 1))
res = T.astype(np.float64) * (1 - mk[..., None]) + col * mk[..., None]
cv2.imwrite(out, np.clip(res, 0, 255).astype(np.uint8))
print('tris', len(tris), 'splat px', len(ys))
