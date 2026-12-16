# MH 얼굴 정면 렌더(lmwarp.py 가 쓰는 카메라 값과 같게) -> detect.py 로 /tmp/mhlm.json 을 만들 때 씀
# 원래 쓴 명령은 남지 않아 lmwarp.py 의 카메라(cam 0,157,60 / fov 24 / 800px)에 맞춰 다시 만든 것
import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from mhlib import load_obj; from view import show, tri; import numpy as np
V = np.load(sys.argv[1] if len(sys.argv) > 1 else '/home/user/rt/fit1.npz')['V']
_, _, FA, _, G = load_obj(); body = [FA[k] for k, g in enumerate(G) if g == 'body']
cams = [{'pos': [0, 157, 60], 'at': [0, 157, 0], 'fov': 24}]
show([{'pos': V, 'idx': tri(body), 'color': 0xd8b4a0}], cams, sys.argv[2] if len(sys.argv) > 2 else '/tmp/mhface_%d.png', 800, 800)
