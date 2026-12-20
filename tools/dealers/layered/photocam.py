# 전신 사진 보기(앞·옆·뒤): 자세 잡은 몸 → 정사영 2D → (닮음 + TPS) → 사진 픽셀
import json, numpy as np, cv2
from scipy.interpolate import RBFInterpolator
from rig import Rig
AX = {'front': (np.array([1, 0, 0.]), np.array([0, 1, 0.]), np.array([0, 0, 1.])),   # (화면 오른쪽, 위, 카메라 쪽)
      'side': (np.array([0, 0, -1.]), np.array([0, 1, 0.]), np.array([1, 0, 0.])),
      'back': (np.array([-1, 0, 0.]), np.array([0, 1, 0.]), np.array([0, 0, -1.]))}
class PhotoCam:
    def __init__(self, n, view, smooth=30.0, extra=None):
        self.n, self.view = n, view
        J = json.load(open(f'/home/user/ly/d{n}/views.json'))
        self.rot = {k: np.array(v) for k, v in J['rot'].items()}
        v = J['views'][view]
        A = np.array(v['model']); B = np.array(v['photo'])
        if extra is not None:  # 더 맞춘 대응점 (모델 2D, 사진 u,w)
            A = np.concatenate([A, extra[0]]); B = np.concatenate([B, extra[1]])
        self.s, self.t = v['s'], np.array(v['t'])
        res = B - (self.s * A + self.t)
        self.tps = RBFInterpolator(A, res, kernel='thin_plate_spline', smoothing=smooth)
        self.r, self.u, self.c = AX[view]
    def model2d(self, p): return np.stack([p @ self.r, p @ self.u], -1)
    def proj(self, p):
        """자세 잡은 몸 좌표 p → (사진 픽셀 x, y), 깊이(카메라에서 멀수록 큼)"""
        a = self.model2d(p); b = self.s * a + self.t + self.tps(a)
        return np.stack([b[:, 0], -b[:, 1]], 1), -(p @ self.c)
    @property
    def vdir(self): return self.c
def posed(n, P, si, sw, names=None):
    R = Rig(); J = json.load(open(f'/home/user/ly/d{n}/views.json'))
    W = R.pose({k: np.array(v) for k, v in J['rot'].items()})
    return R.skin(P, si.astype(int), sw, W, names)
