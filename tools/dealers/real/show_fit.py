import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from mhlib import *; from view import show, tri; from f08 import load; import numpy as np
F8 = load(); d = np.load('/home/user/rt/fit1.npz'); V = d['V']
_, _, FA, _, G = load_obj(); body = [FA[k] for k, g in enumerate(G) if g == 'body']
n = F8['P'].shape[0]
cams = [{'pos': [0, 100, 320], 'at': [0, 95, 0], 'fov': 40}, {'pos': [0, 160, 45], 'at': [0, 158, 0], 'fov': 40}, {'pos': [95, 100, 40], 'at': [55, 100, 0], 'fov': 40}, {'pos': [-120, 160, 30], 'at': [0, 158, 0], 'fov': 14}]
show([{'pos': V, 'idx': tri(body), 'color': 0xd0a090}, {'pos': F8['P'], 'idx': np.arange(n), 'color': 0x3060ff, 'wire': True}], cams, '/tmp/fit_%d.png', 600, 600)
