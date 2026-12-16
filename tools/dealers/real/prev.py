import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from view import show; import numpy as np
def weld(V, T, TT, VT):
    key = T.ravel().astype(np.int64) * 100000 + TT.ravel(); u, first, inv = np.unique(key, return_index=True, return_inverse=True)
    return V[T.ravel()[first]], VT[TT.ravel()[first]], inv.reshape(-1, 3), T.ravel()[first]
if __name__ == '__main__':
    m = np.load(sys.argv[2] if len(sys.argv) > 2 else '/home/user/rt/mhbody.npz'); V, T, TT, VT = m['V'], m['T'], m['TT'], m['VT']
    tex = sys.argv[1] if len(sys.argv) > 1 else '/dz/real/d8_skin.png'
    P, U, I, _ = weld(V, T, TT, VT)
    cams = [{'pos': [0, 100, 320], 'at': [0, 95, 0], 'fov': 40}, {'pos': [0, 157, 32], 'at': [0, 156, 0], 'fov': 40}, {'pos': [28, 157, 22], 'at': [0, 156, 0], 'fov': 40}, {'pos': [0, 100, -320], 'at': [0, 95, 0], 'fov': 40}]
    show([{'pos': P, 'idx': I.ravel(), 'uv': U, 'tex': tex}], cams, '/tmp/pv_%d.png', 600, 600)
