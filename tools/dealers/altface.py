# Make the fictional faces more distinct from each other (no other face is used).
# usage: altface.py <in png> <out png> '<json params>'
import sys, json, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
src, dst = sys.argv[1:3]; P = json.loads(sys.argv[3])
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
im = cv2.imread(src); h, w = im.shape[:2]
L = np.array([[q.x * w, q.y * h] for q in det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB))).face_landmarks[0]], np.float32)
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=mpt.BaseOptions(model_asset_path='/home/user/dz/models/selfie_multiclass.tflite'), output_confidence_masks=True))
C = np.stack([m.numpy_view().reshape(h, w) for m in seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB))).confidence_masks], -1)
cls = C.argmax(-1)
def poly(idx, blur=5):
    m = np.zeros((h, w), np.float32); cv2.fillPoly(m, [np.int32(L[idx])], 1.0)
    k = int(w * 0.004 * blur) | 1; return cv2.GaussianBlur(m, (k * 2 + 1, k * 2 + 1), k)
LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
MOUTH = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
BROW_L = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46]; BROW_R = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
# 1. face shape: widen/narrow the lower face (jaw/cheeks) with a smooth horizontal warp around the face centre
if P.get('jaw'):
    cx = L[1, 0]; ytop, ybot = L[1, 1], L[152, 1]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    t = np.clip((yy - ytop) / max(1, ybot - ytop), 0, 1.2); band = np.exp(-((yy - (ytop + ybot) / 2 - (ybot - ytop) * 0.25) / ((ybot - ytop) * 0.7)) ** 2)
    fw = (L[454, 0] - L[234, 0]) / 2
    d = (xx - cx) / fw; fall = np.exp(-(np.maximum(np.abs(d) - 1.0, 0) / 0.35) ** 2)
    k = 1 + P['jaw'] * band * fall
    mx = cx + (xx - cx) / k; im2 = cv2.remap(im, mx, yy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    im = im2; lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32); L[:, 0] = cx + (L[:, 0] - cx) * np.interp(L[:, 1], [ytop, ybot], [1, 1 + P['jaw'] * 0.6])
# 2. skin tone (face + neck + body skin), keep detail
skin = ((cls == 2) | (cls == 3)).astype(np.float32); skin = cv2.GaussianBlur(skin, (15, 15), 4)
if P.get('skin'): lab += np.float32(P['skin'])[None, None] * skin[..., None]
# 3. blush
if P.get('blush'):
    m = np.zeros((h, w), np.float32)
    for c in (205, 425):
        cv2.circle(m, tuple(int(v) for v in L[c]), int(w * 0.055), 1, -1)
    m = cv2.GaussianBlur(m, (0, 0), w * 0.03) * skin
    lab[..., 1] += P['blush'] * m; lab[..., 0] -= P['blush'] * 0.3 * m
# 4. lips colour (Lab target, keeps shading)
if P.get('lips'):
    m = np.clip(poly(LIPS, 2) - poly(MOUTH, 1), 0, 1)
    cur = lab[m > 0.5].mean(0); tgt = np.float32(P['lips'])
    lab = lab * (1 - m[..., None]) + (lab - cur + tgt) * m[..., None]
# 5. eyebrows: thicker (dilate) and darker / lighter
if P.get('brow'):
    b = P['brow']
    for idx in (BROW_L, BROW_R):
        m = poly(idx, 1)
        if b.get('thick'):
            k = max(1, int(w * 0.004 * b['thick'])); m = cv2.GaussianBlur(cv2.dilate(m, np.ones((k, k * 2), np.uint8)), (0, 0), k * 0.6)
        dark = b.get('dark', 0)
        lab[..., 0] -= dark * m
# 6. iris colour
if P.get('iris'):
    for c, e in [(468, [469, 470, 471, 472]), (473, [474, 475, 476, 477])]:
        rad = np.linalg.norm(L[e] - L[c], axis=1).mean()
        m = np.zeros((h, w), np.float32); cv2.circle(m, tuple(int(v) for v in L[c]), int(rad * 0.95), 1, -1)
        cv2.circle(m, tuple(int(v) for v in L[c]), int(rad * 0.33), 0, -1)
        m = cv2.GaussianBlur(m, (5, 5), 1.2)
        cur = lab[m > 0.5].mean(0); tgt = np.float32(P['iris'])
        lab = lab * (1 - m[..., None]) + (np.clip(lab - cur, -40, 40) * 0.7 + tgt) * m[..., None]
# 7. beauty marks / freckles
rng = np.random.default_rng(P.get('seed', 1))
for (i, dx, dy, r) in P.get('marks', []):
    p = L[i] + np.float32([dx, dy]) * w; cv2.circle(lab, (int(p[0]), int(p[1])), max(2, int(w * r)), (70, 140, 145), -1, cv2.LINE_AA)
if P.get('freckles'):
    for _ in range(P['freckles']):
        c = L[rng.choice([205, 425, 4, 5, 195])] + rng.normal(0, w * 0.035, 2)
        rr = max(1, int(w * rng.uniform(0.0015, 0.003))); col = lab[int(c[1]), int(c[0])].copy(); col[0] -= 22; col[2] += 6
        cv2.circle(lab, (int(c[0]), int(c[1])), rr, tuple(float(v) for v in col), -1, cv2.LINE_AA)
out = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
cv2.imwrite(dst, out); print('ok', dst)
