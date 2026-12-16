# 3DDFA_V2 (MIT, github.com/cleardusk/3DDFA_V2) run with numpy only (no torch): MobileNetV1 -> 62 3DMM params -> dense face.
# The model files stay in /home/user/ext/3ddfa (not in the game repo).
# usage as module: fit(img_bgr) -> (dense 3xN pts in image px (y down, z toward camera), 68 landmarks 3x68, R, alpha_shp)
import os, pickle, zipfile, io, numpy as np, cv2
D = os.environ.get('TDDFA_DIR', '/home/user/ext/3ddfa')

def load_pth(fp):
    # old (non-zip) torch save format: magic, protocol, sys info, object pickle (storages as persistent ids), storage keys, raw storages
    f = open(fp, 'rb'); P = pickle.Unpickler
    for _ in range(3): P(f).load()
    stor = {}
    class U(pickle.Unpickler):
        def find_class(self, mod, name):
            if name == '_rebuild_tensor_v2':
                def rb(st, off, size, stride, *a):
                    return ('T', st, off, tuple(size), tuple(stride))
                return rb
            if name.endswith('Storage'): return name
            if mod == 'collections' and name == 'OrderedDict':
                import collections; return collections.OrderedDict
            if mod == 'torch._utils' and name == '_rebuild_parameter':
                return lambda t, *a: t
            return super().find_class(mod, name)
        def persistent_load(self, pid):
            _, typ, key, loc, n, *view = pid
            stor.setdefault(key, [typ, n]); return key
    obj = U(f).load()
    keys = P(f).load()
    data = {}
    for k in keys:
        typ, n = stor[k]; dt = {'FloatStorage': np.float32, 'LongStorage': np.int64, 'IntStorage': np.int32}[typ]
        cnt = int(np.frombuffer(f.read(8), '<i8')[0]); data[k] = np.frombuffer(f.read(cnt * np.dtype(dt).itemsize), dt)
    def fix(o):
        if isinstance(o, tuple) and len(o) == 5 and o[0] == 'T':
            _, k, off, size, stride = o; arr = data[k][off:]
            return np.lib.stride_tricks.as_strided(arr, size, [st * arr.itemsize for st in stride]).copy() if size else arr[:1].reshape(())
        if isinstance(o, dict): return {kk: fix(v) for kk, v in o.items()}
        return o
    return fix(obj)

sd = {k.replace('module.', ''): v for k, v in load_pth(f'{D}/weights/mb1_120x120.pth')['state_dict'].items()}
pm = pickle.load(open(f'{D}/configs/param_mean_std_62d_120x120.pkl', 'rb'))
bfm = pickle.load(open(f'{D}/configs/bfm_noneck_v3.pkl', 'rb'))
U_ = bfm['u'].astype(np.float32); WS = bfm['w_shp'].astype(np.float32)[:, :40]; WE = bfm['w_exp'].astype(np.float32)[:, :10]
KP = bfm['keypoints'].astype(np.int64)
TRI = pickle.load(open(f'{D}/configs/tri.pkl', 'rb'))

def bn(x, p):
    return (x - sd[p + '.running_mean'][:, None, None]) / np.sqrt(sd[p + '.running_var'][:, None, None] + 1e-5) * sd[p + '.weight'][:, None, None] + sd[p + '.bias'][:, None, None]

def dw(x, w, s):  # depthwise 3x3, pad 1
    C, H, W = x.shape; xp = np.pad(x, ((0, 0), (1, 1), (1, 1)))
    Ho, Wo = (H - 1) // s + 1, (W - 1) // s + 1
    o = np.zeros((C, Ho, Wo), np.float32)
    for ky in range(3):
        for kx in range(3):
            o += xp[:, ky:ky + s * Ho:s, kx:kx + s * Wo:s] * w[:, 0, ky, kx][:, None, None]
    return o

def full(x, w, s):  # full 3x3 conv, pad 1
    Ci, H, W = x.shape; xp = np.pad(x, ((0, 0), (1, 1), (1, 1))); Ho, Wo = (H - 1) // s + 1, (W - 1) // s + 1
    o = np.zeros((w.shape[0], Ho, Wo), np.float32)
    for ky in range(3):
        for kx in range(3):
            o += np.einsum('oc,chw->ohw', w[:, :, ky, kx], xp[:, ky:ky + s * Ho:s, kx:kx + s * Wo:s])
    return o

BLOCKS = [('dw2_1', 1), ('dw2_2', 2), ('dw3_1', 1), ('dw3_2', 2), ('dw4_1', 1), ('dw4_2', 2), ('dw5_1', 1), ('dw5_2', 1), ('dw5_3', 1), ('dw5_4', 1), ('dw5_5', 1), ('dw5_6', 2), ('dw6', 1)]
def net(img120):
    x = (img120.transpose(2, 0, 1).astype(np.float32) - 127.5) / 128
    x = np.maximum(bn(full(x, sd['conv1.weight'], 2), 'bn1'), 0)
    for b, s in BLOCKS:
        x = np.maximum(bn(dw(x, sd[b + '.conv_dw.weight'], s), b + '.bn_dw'), 0)
        x = np.maximum(bn(np.einsum('oc,chw->ohw', sd[b + '.conv_sep.weight'][:, :, 0, 0], x), b + '.bn_sep'), 0)
    x = x.mean((1, 2))
    wk = 'fc.weight' if 'fc.weight' in sd else 'fc_param.weight'
    return sd[wk] @ x + sd[wk.replace('weight', 'bias')]

def roi_bbox(b):
    l, t, r, btm = b; old = (r - l + btm - t) / 2; cx = r - (r - l) / 2; cy = btm - (btm - t) / 2 + old * 0.14; s = int(old * 1.58)
    return [cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2]
def roi_lmk(p):
    b = [p[0].min(), p[1].min(), p[0].max(), p[1].max()]; c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; r = max(b[2] - b[0], b[3] - b[1]) / 2
    L = np.sqrt(2) * 2 * r
    return [c[0] - L / 2, c[1] - L / 2, c[0] + L / 2, c[1] + L / 2]
def crop(img, box):
    sx, sy, ex, ey = [int(round(v)) for v in box]; h, w = img.shape[:2]
    o = np.zeros((ey - sy, ex - sx, 3), np.uint8)
    a, b, c, d = max(sx, 0), max(sy, 0), min(ex, w), min(ey, h)
    o[b - sy:d - sy, a - sx:c - sx] = img[b:d, a:c]; return o

def params(img, box):
    p = net(cv2.resize(crop(img, box), (120, 120)))
    return p * pm['std'] + pm['mean']

def recon(p, box, dense=True):
    R_ = p[:12].reshape(3, 4); R, off = R_[:, :3], R_[:, 3:]
    a_s, a_e = p[12:52, None], p[52:62, None]
    if dense: v = (U_ + WS @ a_s + WE @ a_e).reshape(3, -1, order='F')
    else:
        idx = KP; v = (U_[idx] + WS[idx] @ a_s + WE[idx] @ a_e).reshape(3, -1, order='F')
    v = R @ v + off
    v[0] -= 1; v[2] -= 1; v[1] = 120 - v[1]
    sx, sy, ex, ey = box; s = ((ex - sx) + (ey - sy)) / 240
    v[0] = v[0] * (ex - sx) / 120 + sx; v[1] = v[1] * (ey - sy) / 120 + sy; v[2] *= s; v[2] -= v[2].min()
    return v

def fit(img, bbox):
    box = roi_bbox(bbox); p = params(img, box)
    l68 = recon(p, box, False)
    box = roi_lmk(l68[:2]); p = params(img, box)        # second pass on the landmark box (as 3DDFA_V2 does)
    return recon(p, box, True), recon(p, box, False), p

if __name__ == '__main__':
    import sys
    img = cv2.imread(sys.argv[1]); h, w = img.shape[:2]
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    L = np.array([[q.x * w, q.y * h] for q in r.face_landmarks[0]])
    bb = [L[:, 0].min(), L[:, 1].min() + 0.08 * (L[:, 1].max() - L[:, 1].min()), L[:, 0].max(), L[:, 1].max()]
    V, l68, p = fit(img, bb)
    o = img.copy()
    for x, y in V[:2, ::40].T: cv2.circle(o, (int(x), int(y)), 1, (0, 255, 0), -1)
    for x, y in l68[:2].T: cv2.circle(o, (int(x), int(y)), 3, (0, 0, 255), -1)
    cv2.imwrite(sys.argv[2], o); print('shape params', np.round(p[12:20], 2))
