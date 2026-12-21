# F08 원래 메시에서 남겨 쓰는 것: 눈알, 입안(이·혀), 속눈썹 (바인드 좌표)
import sys, numpy as np
sys.path.insert(0, '/home/user/dz/tools'); sys.path.insert(0, '/home/user/rt')
from f08 import load
_F = None
def F8():
    global _F
    if _F is None: _F = load()
    return _F
def tris(kind):
    F = F8(); P = F['P'].astype(float); uv = F['uv'].astype(float); n = len(P); t8 = np.arange(n).reshape(-1, 3); tm = F['mat'][t8[:, 0]]
    u, w = uv[:, 0], uv[:, 1]
    inEye = ((u - 0.262) ** 2 + (1 - w - 0.93) ** 2) < 0.065 ** 2
    mouth = ((u < 0.105) & (w < 0.37)) | ((u < 0.3) & (w < 0.185))
    if kind == 'eye': sel = (tm == 1) & inEye[t8].all(1)
    elif kind == 'mouth': sel = (tm == 1) & mouth[t8].all(1) & ~inEye[t8].all(1)
    elif kind == 'hair': sel = tm == 2
    return t8[sel]
