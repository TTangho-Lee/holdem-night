import json, base64, numpy as np
def load(path='/home/user/dz/f08.json'):
    d = json.load(open(path))
    dec = lambda s, t: np.frombuffer(base64.b64decode(s), dtype=t)
    n = d['n']
    F = dict(P=dec(d['P'], np.float32).reshape(n, 3), N=dec(d['N'], np.float32).reshape(n, 3), uv=dec(d['uv'], np.float32).reshape(n, 2),
             si=dec(d['si'], np.uint16).reshape(n, 4), sw=dec(d['sw'], np.float32).reshape(n, 4))
    mat = np.zeros(n, int)
    for g in d['groups']: mat[g['start']:g['start'] + g['count']] = g['materialIndex']
    F['mat'] = mat; F['mats'] = d['mats']
    F['bones'] = d['bones']; F['allBones'] = d['allBones']
    F['bw'] = {b['name']: np.array(b['world']).reshape(4, 4).T for b in d['allBones']}
    F['d'] = d
    return F
