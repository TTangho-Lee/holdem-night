# MakeHuman (CC0) base mesh tools: load obj, apply targets, mhclo proxies, skeleton joints, weights
import numpy as np, json, os
MH = '/home/claude/ext/mh/makehuman/data'
def load_obj(path=MH + '/3dobjs/base.obj'):
    V, VT, F, FT, G = [], [], [], [], []
    g = None
    for ln in open(path):
        if ln.startswith('v '): V.append([float(x) for x in ln.split()[1:4]])
        elif ln.startswith('vt '): VT.append([float(x) for x in ln.split()[1:3]])
        elif ln.startswith('g '): g = ln.split()[1]
        elif ln.startswith('f '):
            parts = ln.split()[1:]
            F.append([int(p.split('/')[0]) - 1 for p in parts]); FT.append([int(p.split('/')[1]) - 1 if '/' in p and p.split('/')[1] else -1 for p in parts]); G.append(g)
    return np.array(V), np.array(VT), F, FT, G
def load_target(name):
    idx, d = [], []
    for ln in open(f'{MH}/targets/{name}.target'):
        if ln.startswith('#') or not ln.strip(): continue
        p = ln.split(); idx.append(int(p[0])); d.append([float(x) for x in p[1:4]])
    return np.array(idx, dtype=int), np.array(d).reshape(-1, 3)
def apply_targets(V, ts):
    V = V.copy()
    for name, w in ts:
        i, d = load_target(name); V[i] += w * d
    return V
def load_mhclo(path):
    out = {}; refs = []; mode = None
    for ln in open(path):
        p = ln.split()
        if not p or p[0].startswith('#'): continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'): out[p[0]] = (int(p[1]), int(p[2]), float(p[3])); continue
        if p[0] == 'obj_file': out['obj'] = p[1]; continue
        if p[0] == 'verts': mode = 'v'; continue
        if p[0] in ('delete_verts', 'material', 'z_depth', 'name', 'uuid', 'basemesh', 'tag'): mode = None if p[0] == 'delete_verts' else mode; continue
        if mode == 'v' and len(p) >= 9: refs.append([float(x) for x in p[:9]])
        elif mode == 'v' and len(p) == 1: refs.append([float(p[0]), 0, 0, 1, 0, 0, 0, 0, 0])
    out['refs'] = np.array(refs); return out
def fit_mhclo(clo, V):
    r = clo['refs']; i = r[:, :3].astype(int); w = r[:, 3:6]; o = r[:, 6:9]
    sc = []
    for k, ax in (('x_scale', 0), ('y_scale', 1), ('z_scale', 2)):
        a, b, d = clo[k]; sc.append(abs(V[a, ax] - V[b, ax]) / d)
    return (V[i] * w[:, :, None]).sum(1) + o * np.array(sc)
def skeleton():
    s = json.load(open(MH + '/rigs/default.mhskel')); return s
def joint_pos(s, V):
    return {k: V[np.array(v)].mean(0) for k, v in s['joints'].items()}
def weights():
    return json.load(open(MH + '/rigs/default_weights.mhw'))['weights']
