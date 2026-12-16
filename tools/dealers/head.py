# Head texture = face projection result with the base hair recolored to the photo's hair colour.
# usage: head.py <face-projected head png> <photo dir> <out jpg> [size]
import sys, numpy as np, cv2
src, ph, out = sys.argv[1:4]; size = int(sys.argv[4]) if len(sys.argv) > 4 else 1024; FACE = sys.argv[5] if len(sys.argv) > 5 else 'face'
T = cv2.imread(src); S = T.shape[0]
base = cv2.imread('src/Female_Adult_08/head_color.png'); base = cv2.resize(base, (S, S))
lab = cv2.cvtColor(base, cv2.COLOR_BGR2LAB).astype(np.float32)
hair = ((lab[..., 0] < 135) & (lab[..., 1] > 128) & (lab[..., 2] > 128)) | ((lab[..., 0] > 3) & (lab[..., 0] < 50))
yy, xx = np.mgrid[0:S, 0:S]
hair &= ~((xx < 0.36 * S) & (yy > 0.83 * S))  # eye / mouth island
import os as _os
if _os.path.exists(src + '_mask.npy'):  # never recolour inside the projected face (brows, lids, lips)
    fm = cv2.resize(np.load(src + '_mask.npy').astype(np.float32), (S, S)) > 0.03
    hair &= ~cv2.dilate(fm.astype(np.uint8), np.ones((15, 15), np.uint8)).astype(bool)
hair = cv2.morphologyEx(hair.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
hair = cv2.dilate(hair, np.ones((3, 3), np.uint8)).astype(bool)
px = []
for v in ['front', 'back', 'side']:
    im = cv2.imread(f'{ph}/{v}.png'); cl = cv2.imread(f'{ph}/{v}_cls.png', 0)
    px.append(im[cl == 1])
px = np.concatenate(px).reshape(-1, 1, 3)
pl = cv2.cvtColor(px, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
hl = lab[hair]
# match mean and spread per channel (keeps the strand texture)
m_p, s_p = pl.mean(0), pl.std(0) + 1e-3; m_h, s_h = hl.mean(0), hl.std(0) + 1e-3
k = np.minimum(s_p / s_h, 1.6); k[1:] = np.minimum(k[1:], 1.2)
tl = cv2.cvtColor(T, cv2.COLOR_BGR2LAB).astype(np.float32)
new = (lab - m_h) * k + m_p
# 밝은 머리색(금발)일 때 원래 머리선 가장자리(피부와 섞인 곳)가 하얗게 뜨지 않게 사진 머리 색 범위 안으로
new = np.clip(new, m_p - 2.2 * s_p, m_p + 1.6 * s_p)
hm = cv2.GaussianBlur(hair.astype(np.float32), (7, 7), 1.5)[..., None]
o = tl * (1 - hm) + new * hm
# neck: blend the head skin toward the body photo skin so the collar seam disappears
import json, os
sj = os.path.join(os.path.dirname(out), 'skin.json')
if os.path.exists(sj):
    body = np.array(json.load(open(sj))['skinLab'], np.float32)
    BP = np.fromfile('bk/b08/uv_body_pos.f32', np.float32).reshape(1024, 1024, 4)[::-1]
    bt = cv2.cvtColor(cv2.imread(os.path.join(os.path.dirname(out), 'body_color.jpg')), cv2.COLOR_BGR2LAB).astype(np.float32)
    sel = (BP[..., 3] > 0) & (BP[..., 1] > 121) & (BP[..., 1] < 130) & (np.abs(BP[..., 0]) < 9) & (BP[..., 2] > 0)
    cand = bt[sel]
    if len(cand) > 50:
        dist = np.linalg.norm(cand[:, 1:] - body[1:], axis=1); cand = cand[dist < 12]
        if len(cand) > 50: body = np.median(cand, 0); print('neck target from chest', body.round(1), len(cand))
    HP = np.fromfile('bk/b08/uv_head_pos.f32', np.float32).reshape(1024, 1024, 4)[::-1]
    Y = cv2.resize(HP[..., 1], (S, S), interpolation=cv2.INTER_NEAREST); hv = cv2.resize((HP[..., 3] > 0).astype(np.uint8), (S, S), interpolation=cv2.INTER_NEAREST) > 0
    hp = os.path.join(os.path.dirname(out), '_head_hair.png')
    if os.path.exists(hp):
        HH = cv2.resize(cv2.imread(hp, cv2.IMREAD_UNCHANGED), (S, S))
        got = HH[..., 3] > 128
        pl2 = cv2.cvtColor(HH[..., :3], cv2.COLOR_BGR2LAB).astype(np.float32)
        tn = np.clip((146 - Y) / 6, 0, 1) * got * hv * ~hair
        tn = cv2.GaussianBlur(tn.astype(np.float32), (9, 9), 2)[..., None]
        o = o * (1 - tn) + pl2 * tn
    neck = hv & ~hair & (Y < 147) & (Y > 120)
    cur = o[neck].mean(0); print('neck cur', cur.round(1))
    t = np.clip((152 - Y) / 10, 0, 1) * hv * ~hair
    t = cv2.GaussianBlur(t.astype(np.float32), (15, 15), 4)
    pass
# eyes: recolour the iris to the face photo's iris
try:
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
    F = cv2.imread(f'{ph}/{FACE}.png'); h, w = F.shape[:2]
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(F, cv2.COLOR_BGR2RGB)))
    L = np.array([[q.x * w, q.y * h] for q in r.face_landmarks[0]])
    ir = []
    for c, e in [(468, [469, 470, 471, 472]), (473, [474, 475, 476, 477])]:
        rad = np.linalg.norm(L[e] - L[c], axis=1).mean()
        m = np.zeros((h, w), np.uint8); cv2.circle(m, tuple(int(v) for v in L[c]), max(2, int(rad * 0.75)), 1, -1)
        cv2.circle(m, tuple(int(v) for v in L[c]), max(1, int(rad * 0.3)), 0, -1)
        ir.append(F[m > 0])
    ir = cv2.cvtColor(np.concatenate(ir).reshape(-1, 1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    isl = (xx < 0.36 * S) & (yy > 0.83 * S)
    iris = isl & (lab[..., 1] < 126) & (lab[..., 0] > 30)
    iris = cv2.dilate(iris.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    if iris.sum() > 50:
        mi = lab[iris].mean(0); o[iris] = (lab[iris] - mi) * [0.8, 0.6, 0.6] + np.median(ir, 0)
        print('iris', np.median(ir, 0).round(1), 'px', int(iris.sum()))
except Exception as ex: print('iris skip', ex)
res = cv2.cvtColor(np.clip(o, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
# pad UV islands into the empty gaps so hair cards that sample past an island edge don't pick up black
gap = base.max(2) < 8
res[gap] = 0; known = (~gap).astype(np.float32)
acc = res.astype(np.float32) * known[..., None]; w = known.copy()
for _ in range(40):
    if not (w == 0).any(): break
    a2 = cv2.blur(acc, (5, 5)); w2 = cv2.blur(w, (5, 5))
    fill = (w == 0) & (w2 > 0)
    acc[fill] = a2[fill] / w2[fill][:, None]; w[fill] = 1
res = np.clip(acc, 0, 255).astype(np.uint8)
cv2.imwrite(out, cv2.resize(res, (size, size), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 92])
print('hair photo Lab', m_p.round(1), 'base', m_h.round(1))
# hair cards (alpha texture): same colour match, written once per dealer next to the head texture
if FACE == 'face':
    op = cv2.imread('src/Female_Adult_08/opacity_color.png', cv2.IMREAD_UNCHANGED)
    olab = cv2.cvtColor(op[..., :3], cv2.COLOR_BGR2LAB).astype(np.float32); om = op[..., 3] > 100
    m_o, s_o = olab[om].mean(0), olab[om].std(0) + 1e-3
    ko = np.minimum(s_p / s_o, 1.6); ko[1:] = np.minimum(ko[1:], 1.2)
    nl = np.clip((olab - m_o) * ko + m_p, 0, 255).astype(np.uint8)
    rgba = np.dstack([cv2.cvtColor(nl, cv2.COLOR_LAB2BGR), op[..., 3]])
    rgba = cv2.resize(rgba, (1024, 1024), interpolation=cv2.INTER_AREA)
    cv2.imwrite(os.path.join(os.path.dirname(out), 'opacity.webp'), rgba, [cv2.IMWRITE_WEBP_QUALITY, 85])
    print('opacity recoloured')
