import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/rt'); import numpy as np
from mhlib import load_obj; from view import show, tri
V = np.load(sys.argv[1])['V']; _, _, FA, _, G = load_obj(); body = [FA[k] for k, g in enumerate(G) if g == 'body']
cams = [{'pos': [0, 157, 32], 'at': [0, 156, 0], 'fov': 40}, {'pos': [28, 157, 22], 'at': [0, 156, 0], 'fov': 40}]
show([{'pos': V, 'idx': tri(body), 'color': 0xd8b4a0}], cams, sys.argv[2], 500, 500)
