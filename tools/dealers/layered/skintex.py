# 피부 텍스처: 머리 부위 = 얼굴 사진 투영(얼굴·두피의 머리카락 색) + 전신 사진은 머리카락 칸만(두피 색), 나머지는 피부색
#              몸 부위 = 얼굴 사진 볼 색을 고른 피부색 (낮은 해상도 전신 사진의 얼룩·조명 대신), 목 이음새는 머리 텍스처 색에서 이어짐
# python3 skintex.py <n> → d<n>/tex_head.png, d<n>/tex_body.png, d<n>/parts.npz, d<n>/skin.json
import sys, os, json, numpy as np, cv2
from scipy.spatial import cKDTree
sys.path.insert(0, '/home/user/ly')
import mhbody, parts, bake, photocam, common, gl
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
t = mhbody.topology(); T, TT, VT = t['T'], t['TT'], t['VT']
V0 = np.load(f'{D}/body.npz')['V']; si, sw, names = mhbody.weights(); si = si.astype(int)
wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
R = common.rig(); Wp = R.pose(photocam.PhotoCam(n, 'front').rot)
Pp = R.skin(Va, si, sw, Wp, names)
head, body, remap = parts.split()
cam = np.load(f'{D}/ph_cam.npz'); cs, cR, ct = cam['s'], cam['R'], cam['t']
Jh = R.bind['Bip01_Head'][:3, 3]; Jn = R.bind['Bip01_Neck'][:3, 3]; shift = (Jn + k * (Jh - Jn)) - Jh
def face_proj(p):
    L = ((p - shift - ct) @ cR) / cs; return np.stack([L[:, 0], -L[:, 1]], 1), -L[:, 2] * cs
face_img = cv2.imread(f'{IN}/face.png'); face_cls = cv2.imread(f'{IN}/face_cls.png', 0)
fdir = cR @ np.array([0, 0, 1.0])
Lm = cam['L']; poly = lambda ids: np.array([[Lm[i, 0], -Lm[i, 1]] for i in ids], np.int32)
mk = np.zeros(face_cls.shape, np.uint8)
for ids in ([50, 101, 118, 117, 123, 187, 205], [280, 330, 347, 346, 352, 411, 425], [67, 109, 10, 338, 297, 299, 9, 69]):
    cv2.fillPoly(mk, [poly(ids)], 1)
skin_col = np.median(face_img[(mk > 0) & (face_cls == 3)].astype(float), 0)
# 몸 피부색: 얼굴 사진의 목·어깨 피부(칸 2) 가운데 값 (볼 색보다 목과 잘 이어짐), 없으면 볼 색
_neck = face_img[face_cls == 2].astype(float)
if len(_neck) > 500:
    _lu = _neck.mean(1); _neck = _neck[(_lu > np.percentile(_lu, 30)) & (_lu < np.percentile(_lu, 85))]
    body_col = np.median(_neck, 0)
else: body_col = skin_col
print('skin BGR', np.round(skin_col), 'body BGR', np.round(body_col))
# 눈 안쪽(흰자·눈동자)은 피부로 메움: 3D 눈알이 따로 있어서, 사진 눈동자가 눈꺼풀 살에 찍히면 눈이 둘로 보임
EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
EYE_R = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]
em = np.zeros(face_cls.shape, np.uint8)
for ids in (EYE_L, EYE_R): cv2.fillPoly(em, [poly(ids)], 255)
em = cv2.erode(em, np.ones((3, 3), np.uint8))  # 가장자리(속눈썹 선)는 남김
face_img = cv2.inpaint(face_img, em, 9, cv2.INPAINT_TELEA)
HAIR_IN_HEAD = bool(json.load(open(f'{D}/style.json')).get('hair_in_head', False)) if os.path.exists(f'{D}/style.json') else False
# 머리 텍스처에는 피부만 (머리카락 칸을 구우면 귀 앞·목덜미에 머리 얼룩이 남음. 두피는 머리카락 덮개가 가림)
views = [bake.View('face', face_proj, fdir, face_img, face_cls, [1, 2, 3] if HAIR_IN_HEAD else [2, 3], weight=8.0, power=1.0, erode=6)]
for v in (('front', 'side', 'back') if HAIR_IN_HEAD else ()):  # 몸 사진은 얼굴 사진과 밝기가 달라 볼에 경계가 생김: 얼굴 사진만 쓰고 나머지는 부드럽게 채움
    pc = photocam.PhotoCam(n, v)
    views.append(bake.View(v, pc.proj, pc.vdir, cv2.imread(f'{IN}/{v}.png'), cv2.imread(f'{IN}/{v}_cls.png', 0), [1] if HAIR_IN_HEAD else [2, 3], weight=0.5, power=2.0, erode=2))
if not HAIR_IN_HEAD:
    # 피부 칸이라도 피부색과 먼 픽셀(머리카락 끝·비녀 등 구분이 번진 곳)은 굽지 않음
    _sl = cv2.cvtColor(np.uint8([[np.clip(skin_col, 0, 255)]]), cv2.COLOR_BGR2LAB)[0, 0].astype(np.float32)
    for _v in views:
        _lb = cv2.cvtColor(_v.img, cv2.COLOR_BGR2LAB).astype(np.float32)
        _ab = np.linalg.norm(_lb[..., 1:] - _sl[1:], axis=-1); _ok = (_ab < 16) & (_lb[..., 0] > _sl[0] - 55)
        _ok = cv2.erode(_ok.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        if _v.name == 'face':  # 얼굴 안(눈·눈썹·입술)은 색과 상관없이 그대로
            _fh = np.zeros(_ok.shape, np.uint8); cv2.fillPoly(_fh, [cv2.convexHull(np.stack([Lm[:, 0], -Lm[:, 1]], 1).astype(np.int32))], 1)
            _ok |= cv2.erode(_fh, np.ones((9, 9), np.uint8)) > 0
        _v.okmask = _v.okmask * _ok.astype(np.float32)
vi, uv, I = mhbody.split_uv(V0, T, TT, VT, head); UV = remap(uv)
col, w, cov = bake.bake(views, Pp[vi], I, UV, 2048, match=False)
known = w > 1e-6
fillc = bake.fill(col, known)
far = cv2.distanceTransform((~known).astype(np.uint8), cv2.DIST_L2, 5); a = np.clip(far / 60.0, 0, 1)[..., None]
fillc = fillc * (1 - a) + body_col * a
head_tex = np.where(known[..., None], col, fillc)
cv2.imwrite(f'{D}/tex_head.png', np.clip(head_tex, 0, 255).astype(np.uint8))
vb, uvb, Ib = mhbody.split_uv(V0, T, TT, VT, body)
pos, nrm, covb = bake.texel_map(V0[vb], Ib, uvb, 2048)
seam = np.array(sorted(set(T[head].ravel()) & set(T[body].ravel())))
loc = {v_: i for i, v_ in enumerate(vi)}
su = np.array([UV[loc[v_]] for v_ in seam])
sc = bake.sample(head_tex.astype(np.float32), su[:, 0] * 2048 - 0.5, (1 - su[:, 1]) * 2048 - 0.5)
pp = pos[covb]; d, j = cKDTree(V0[seam]).query(pp)
f = np.clip(d / 5.0, 0, 1); f = f * f * (3 - 2 * f)
bcol = (1 - f)[:, None] * sc[j] + f[:, None] * body_col
hand = (np.abs(pp[:, 0]) > 45) | (pp[:, 1] < 12)
bcol[hand] = bcol[hand] * np.array([0.96, 0.97, 1.04])
body_tex = np.zeros((2048, 2048, 3), np.float32); body_tex[covb] = bcol
body_tex = bake.fill(body_tex, covb)
cv2.imwrite(f'{D}/tex_body.png', np.clip(body_tex, 0, 255).astype(np.uint8))
np.savez(f'{D}/parts.npz', head_vi=vi, head_UV=UV, head_I=I, body_vi=vb, body_UV=uvb, body_I=Ib)
json.dump({'skin_bgr': skin_col.tolist()}, open(f'{D}/skin.json', 'w'))
