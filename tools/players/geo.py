import os
RAW = os.environ.get('RAW', '/tmp/players_raw')
import json, numpy as np
def load(n):
    r = json.load(open(f'{RAW}/{n}/rig.json')); b = open(f'{RAW}/{n}/geo.bin', 'rb').read(); m = r['meshes'][0]
    at = lambda k, t: np.frombuffer(b, t, m[k][1], m[k][0])
    P = at('pos', 'f4').reshape(-1, 3).astype(float); N = at('nrm', 'f4').reshape(-1, 3).astype(float); U = at('uv', 'f4').reshape(-1, 2).astype(float); W = at('sw', 'f4').reshape(-1, 4).astype(float); S = at('si', 'u4').reshape(-1, 4).astype(int)
    B = np.array(m['bind']).reshape(4, 4).T; P = P @ B[:3, :3].T + B[:3, 3]; N = N @ np.linalg.inv(B[:3, :3]); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    mat = np.zeros(len(P) // 3, int)
    for g in m['groups']: mat[g['start'] // 3:(g['start'] + g['count']) // 3] = ['body', 'head', 'opacity'].index(m['mats'][g['materialIndex']].split('_')[1])
    bones = [r['nodes'][i]['name'].replace('Bip01_', '') for i in m['bones']]
    return dict(rig=r, mesh=m, P=P, N=N, U=U, W=W, S=S, mat=mat, bones=bones)
if __name__ == '__main__':
    import sys
    for n in sys.argv[1:]:
        d = load(n); P = d['P'].reshape(-1, 3, 3); print(n, 'bind', np.round(np.array(d['mesh']['bind']), 3).tolist())
        for k in range(3):
            q = P[d['mat'] == k].reshape(-1, 3)
            if len(q): print(' ', ['body', 'head', 'opacity'][k], len(q) // 3, 'tris', q.min(0).round(1), q.max(0).round(1), 'uv', d['U'].reshape(-1, 3, 2)[d['mat'] == k].reshape(-1, 2).min(0).round(2), d['U'].reshape(-1, 3, 2)[d['mat'] == k].reshape(-1, 2).max(0).round(2))
        inv = [np.linalg.inv(np.array(i).reshape(4, 4).T)[:3, 3].round(1).tolist() for i in d['mesh']['inv']]
        print({b: v for b, v in zip(d['bones'], inv) if b in ('Head', 'LEye', 'REye', 'Neck', 'L_Hand', 'L_Finger2', 'MJaw', 'LMouthCorner', 'L_UpperArm', 'L_Forearm')}); print('wsum', d['W'].sum(1).min(), d['W'].sum(1).max())
