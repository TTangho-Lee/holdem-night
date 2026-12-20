# 사진을 메시 텍스처로 굽기: 텍셀마다 3D 위치·법선을 래스터로 얻고, 보기마다 (모델 점 → 사진 픽셀, 보는 방향, 가려짐) 로 색을 모아 가중 평균
import numpy as np, cv2
import gl

def texel_map(P, I, UV, R, N=None):
    """→ pos (R,R,3), nrm (R,R,3), cov (R,R) bool. 이미지 위쪽 = v 1"""
    if N is None: N = gl.vnormals(P, I)
    a, tid = gl.raster(gl.uv_clip(UV), I, np.concatenate([P, N], 1)[:, :3], R, R)
    b, _ = gl.raster(gl.uv_clip(UV), I, N, R, R)
    cov = tid >= 0
    nrm = b / np.maximum(np.linalg.norm(b, axis=2, keepdims=True), 1e-9)
    return a, nrm, cov

class View:
    """proj(p): (N,3) 모델 점 → (N,2) 사진 픽셀(x 오른쪽, y 아래) 과 깊이(작을수록 카메라에 가까움). vdir: 모델 → 카메라 쪽 단위 벡터(정사영)
    img: BGR 사진, cls: 픽셀 구분, ok: 쓸 구분 번호 목록"""
    def __init__(self, name, proj, vdir, img, cls=None, ok=None, weight=1.0, power=2.0, erode=0):
        self.name, self.proj, self.vdir, self.img, self.cls, self.ok, self.weight, self.power = name, proj, np.asarray(vdir, float), img, cls, ok, weight, power
        self.okmask = None
        if cls is not None and ok is not None:
            m = np.isin(cls, ok).astype(np.uint8)
            if erode: m = cv2.erode(m, np.ones((2 * erode + 1, 2 * erode + 1), np.uint8))
            self.okmask = m.astype(np.float32)

def depth_buffer(view, P, I, scale=1.0):
    H, W = view.img.shape[:2]; Hs, Ws = int(H * scale), int(W * scale)
    q, d = view.proj(P)
    dmin, dmax = d.min() - 1, d.max() + 1
    clip = np.stack([q[:, 0] / W * 2 - 1, 1 - q[:, 1] / H * 2, (d - dmin) / (dmax - dmin) * 2 - 1, np.ones(len(q))], 1)
    a, tid = gl.raster(clip, I, d[:, None], Ws, Hs)
    Z = np.where(tid >= 0, a[..., 0], np.inf)
    return Z, (scale, W, H)

def sample(img, x, y, interp=cv2.INTER_LINEAR):
    n = len(x); Wd = 2048; Hd = (n + Wd - 1) // Wd
    def g(a): b = np.zeros(Hd * Wd, np.float32); b[:n] = a; return b.reshape(Hd, Wd)
    o = cv2.remap(img, g(x), g(y), interp, borderMode=cv2.BORDER_REPLICATE)
    return o.reshape(Hd * Wd, -1)[:n] if o.ndim == 3 else o.reshape(-1)[:n]

def bake(views, P, I, UV, R, N=None, tol=0.6, edge_px=4, extra_w=None, sharp=3.0, match=True):
    """→ (색 R×R×3 float 0~255, 가중치 R×R). extra_w(pos, nrm, view) → 텍셀 가중치 곱 (선택)"""
    pos, nrm, cov = texel_map(P, I, UV, R, N)
    pp = pos[cov]; nn = nrm[cov]
    acc = np.zeros((len(pp), 3)); wacc = np.zeros(len(pp))
    per = []
    for v in views:
        Z, (sc, W, H) = depth_buffer(v, P, I)
        q, d = v.proj(pp)
        zi = sample(Z.astype(np.float32), q[:, 0] * sc - 0.5, q[:, 1] * sc - 0.5, cv2.INTER_NEAREST)
        # 가장자리(깊이가 튀는 곳) 근처는 덜 믿음: 깊이 이미지의 최소 필터로 앞쪽 경계
        Zf = np.where(np.isfinite(Z), Z, 1e6).astype(np.float32)
        zmin = cv2.erode(Zf, np.ones((2 * edge_px + 1, 2 * edge_px + 1), np.uint8))
        zm = sample(zmin, q[:, 0] * sc - 0.5, q[:, 1] * sc - 0.5, cv2.INTER_NEAREST)
        vis = (d <= zi + tol) & (q[:, 0] >= 0) & (q[:, 1] >= 0) & (q[:, 0] < W) & (q[:, 1] < H)
        near_edge = d > zm + 3.0
        f = np.clip(nn @ v.vdir, 0, 1) ** v.power
        w = f * vis * v.weight * np.where(near_edge, 0.15, 1.0)
        if v.okmask is not None:
            w = w * sample(v.okmask, q[:, 0] - 0.5, q[:, 1] - 0.5, cv2.INTER_NEAREST)
        if extra_w is not None: w = w * extra_w(pp, nn, v)
        col = sample(v.img.astype(np.float32), q[:, 0] - 0.5, q[:, 1] - 0.5)
        w = w ** sharp  # 여러 사진이 겹치면 가장 잘 보는 사진이 거의 다 가짐 (어긋난 사진끼리 섞여 흐려지지 않게)
        per.append((v, col, w))
        print(f'  {v.name}: 쓴 텍셀 {int((w > 1e-4).sum())}')
    # 사진마다 노출·색이 달라서, 첫 사진(기준)과 겹치는 곳의 색 비율로 다른 사진 색을 맞춤
    if match and len(per) > 1:
        _, c0, w0 = per[0]
        for i in range(1, len(per)):
            v, c, w = per[i]; both = (w0 > 1e-3 * w0.max()) & (w > 1e-3 * max(w.max(), 1e-12))
            if both.sum() > 200:
                g = np.median(c0[both], 0) / np.maximum(np.median(c[both], 0), 1)
                g = np.clip(g, 0.7, 1.4); per[i] = (v, c * g, w); print(f'  {v.name}: 색 맞춤 {np.round(g, 2)}')
    for v, col, w in per:
        acc += w[:, None] * col; wacc += w
    out = np.zeros((R, R, 3), np.float32); wt = np.zeros((R, R), np.float32)
    out[cov] = acc / np.maximum(wacc, 1e-6)[:, None]; wt[cov] = wacc
    return out, wt, cov

def fill(img, known, iters=12):
    """모르는 곳을 아는 곳 색으로 채움 (밀고 당기기 피라미드)"""
    img = img.astype(np.float32); k = known.astype(np.float32)
    levels = []
    a, m = img * k[..., None], k
    while min(a.shape[:2]) > 4:
        levels.append((a, m))
        a = cv2.resize(a, (a.shape[1] // 2, a.shape[0] // 2), interpolation=cv2.INTER_AREA)
        m = cv2.resize(m, (m.shape[1] // 2, m.shape[0] // 2), interpolation=cv2.INTER_AREA)
    col = a / np.maximum(m, 1e-6)[..., None]
    for a, m in reversed(levels):
        up = cv2.resize(col, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LINEAR)
        mm = np.clip(m, 0, 1)[..., None]
        col = np.where(m[..., None] > 1e-6, a / np.maximum(m, 1e-6)[..., None], up) * mm + up * (1 - mm)
    return col
