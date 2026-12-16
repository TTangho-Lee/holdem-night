import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
import os
from mhlib import *; from f08 import load
import numpy as np, re
F8 = load(); bw = F8['bw']
def fpos(n): return bw['Bip01_' + n][:3, 3].copy()
V0, VT, FA, FT, G = load_obj()
ts = [('macrodetails/universal-female-young-averagemuscle-averageweight', 1.0), ('macrodetails/asian-female-young', 1.0),
      ('macrodetails/height/female-young-averagemuscle-averageweight-maxheight', 0.5)]
V = apply_targets(V0, ts) * 10.0  # cm
body = [k for k, g in enumerate(G) if g == 'body']
bv = np.unique(np.concatenate([FA[k] for k in body]))
# global: put feet on 0, center x
s = skeleton(); J = joint_pos(s, V)
def mj(b, end='head'): return J[f'{b}____{end}']
# ---- group mapping
def grp(b):
    m = re.match(r'(.*?)(?:\.([LR]))?$', b); base, side = m.group(1), m.group(2)
    S = side or ''
    if base in ('root', 'spine05', 'pelvis'): return 'Pelvis'
    if base == 'spine04': return 'Spine'
    if base == 'spine03': return 'Spine1'
    if base in ('spine02', 'spine01', 'breast'): return 'Spine2'
    if base.startswith('neck'): return 'Neck'
    if base == 'clavicle' or base == 'shoulder01': return f'{S}_Clavicle'
    if base.startswith('upperarm'): return f'{S}_UpperArm'
    if base.startswith('lowerarm'): return f'{S}_Forearm'
    if base in ('wrist',) or base.startswith('metacarpal'): return f'{S}_Hand'
    mf = re.match(r'finger(\d)-(\d)', base)
    if mf:
        f, k = int(mf.group(1)), int(mf.group(2)); return f'{S}_Finger{f-1}' + ('' if k == 1 else str(f - 1) + str(k - 1))[1:] if False else f'{S}_Finger{f-1}' + ('' if k == 1 else str(k - 1))
    if base.startswith('upperleg'): return f'{S}_Thigh'
    if base.startswith('lowerleg'): return f'{S}_Calf'
    if base == 'foot': return f'{S}_Foot'
    if base.startswith('toe'): return f'{S}_Toe0'
    if base == 'jaw' or base.startswith('tongue') or base == 'special04': return 'Head'  # jaw handled later (face rig transfer)
    return 'Head'
S_ = {'L': 'L', 'R': 'R'}
# side convention check: MH .L at +x?
print('MH upperarm01.L x', mj('upperarm01.L')[0], ' F08 L_UpperArm x', fpos('L_UpperArm')[0])
W = weights()
groups = sorted(set(grp(b) for b in W))
print(groups)
# per vertex group weights
nV = len(V); gi = {g: i for i, g in enumerate(groups)}; Wg = np.zeros((nV, len(groups)))
for b, lst in W.items():
    g = gi[grp(b)]
    for v, w in lst: Wg[v, g] += w
sm = Wg.sum(1); print('unweighted body verts', np.sum(sm[bv] < 1e-6)); Wg[sm > 0] /= sm[sm > 0, None]
# ---- segments
def seg_mh(g):
    S, n = (g.split('_') + [''])[:2] if '_' in g else ('', g)
    if g == 'Pelvis': return mj('spine05'), mj('spine04')
    if g == 'Spine': return mj('spine04'), mj('spine03')
    if g == 'Spine1': return mj('spine03'), mj('spine02')
    if g == 'Spine2': return mj('spine02'), mj('neck01')
    if g == 'Neck': return mj('neck01'), mj('head')
    if g == 'Head': return mj('head'), (J['eye.L____head'] + J['eye.R____head']) / 2
    side = g[0]; n = g[2:]
    if n == 'Clavicle': return mj(f'clavicle.{side}'), mj(f'upperarm01.{side}')
    if n == 'UpperArm': return mj(f'upperarm01.{side}'), mj(f'lowerarm01.{side}')
    if n == 'Forearm': return mj(f'lowerarm01.{side}'), mj(f'wrist.{side}')
    if n == 'Hand': return mj(f'wrist.{side}'), mj(f'finger3-1.{side}')
    if n == 'Thigh': return mj(f'upperleg01.{side}'), mj(f'lowerleg01.{side}')
    if n == 'Calf': return mj(f'lowerleg01.{side}'), mj(f'foot.{side}')
    if n == 'Foot': return mj(f'foot.{side}'), mj(f'toe3-1.{side}')
    if n == 'Toe0': return mj(f'toe3-1.{side}'), mj(f'toe3-3.{side}', 'tail')
    m = re.match(r'Finger(\d)(\d?)', n); f = int(m.group(1)) + 1; k = int(m.group(2)) + 1 if m.group(2) else 1
    return mj(f'finger{f}-{k}.{side}'), mj(f'finger{f}-{k}.{side}', 'tail')
kids = {}
for b in F8['allBones']:
    if b['parent']: kids.setdefault(b['parent'][6:], []).append(b['name'][6:])
def seg_f(g):
    a = fpos(g)
    if g == 'Pelvis': return a, fpos('Spine')
    if g == 'Spine2': return a, fpos('Neck')
    if g == 'Neck': return a, fpos('Head')
    if g == 'Head': return a, (fpos('LEye') + fpos('REye')) / 2
    side = g[0]; n = g[2:]
    nxt = {'Clavicle': 'UpperArm', 'UpperArm': 'Forearm', 'Forearm': 'Hand', 'Hand': 'Finger2', 'Thigh': 'Calf', 'Calf': 'Foot', 'Foot': 'Toe0'}
    if n in nxt: return a, fpos(f'{side}_{nxt[n]}')
    if g in ('Spine', 'Spine1'): return a, fpos(kids[g][0] if g == 'Spine' else 'Spine2')
    if n == 'Toe0': return a, a + np.array([0, 0, 6.0])
    m = re.match(r'Finger(\d)(\d?)', n); f, k = m.group(1), m.group(2)
    ch = {'': '1', '1': '2'}
    if k in ch: return a, fpos(f'{side}_Finger{f}{ch[k]}')
    pa = fpos(f'{side}_Finger{f}1'); d = a - pa
    ml = np.linalg.norm(np.subtract(*seg_mh(g)[::-1])); return a, a + d / np.linalg.norm(d) * ml * 1.0
print([ (g, np.round(np.linalg.norm(seg_f(g)[1]-seg_f(g)[0])/np.linalg.norm(seg_mh(g)[1]-seg_mh(g)[0]),2)) for g in groups])

# ---------- transforms
def rot_min(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b
    if np.linalg.norm(v) < 1e-9: return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * (1 / (1 + c))
def kabsch(Pm, Pf):
    cm, cf = Pm.mean(0), Pf.mean(0); H = (Pm - cm).T @ (Pf - cf); U, S, Vt = np.linalg.svd(H); D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
    return Vt.T @ D @ U.T
def stretch(axis, sa, sp):
    a = axis / np.linalg.norm(axis); return sp * np.eye(3) + (sa - sp) * np.outer(a, a)
T = {}
hmid_m = (mj('upperleg01.L') + mj('upperleg01.R')) / 2; hmid_f = (fpos('L_Thigh') + fpos('R_Thigh')) / 2
sh_m = np.linalg.norm(mj('upperarm01.L') - mj('upperarm01.R')); sh_f = np.linalg.norm(fpos('L_UpperArm') - fpos('R_UpperArm'))
hip_m = np.linalg.norm(mj('upperleg01.L') - mj('upperleg01.R')); hip_f = np.linalg.norm(fpos('L_Thigh') - fpos('R_Thigh'))
print('shoulder ratio', sh_f / sh_m, 'hip ratio', hip_f / hip_m)
def seg_T(am, bm, af, bf, Rpre=np.eye(3), sp=None):
    dm = Rpre @ (bm - am); df = bf - af; R = rot_min(dm, df) @ Rpre
    sa = np.linalg.norm(df) / np.linalg.norm(dm); sp = sa if sp is None else sp
    A = stretch(df, sa, sp) @ R
    return A, af - A @ am
# torso
nm, nf = mj('neck01'), fpos('Neck')
sx = (sh_f / sh_m + hip_f / hip_m) / 2
A, t = seg_T(hmid_m, nm, hmid_f, nf, sp=sx)
for g in ('Pelvis', 'Spine', 'Spine1', 'Spine2'): T[g] = (A, t)
torsoA = A
# head: uniform scale from eye distance, eyes mid aligned
em = (J['eye.L____head'] + J['eye.R____head']) / 2; ef = (fpos('LEye') + fpos('REye')) / 2
sh_ = np.linalg.norm(fpos('LEye') - fpos('REye')) / np.linalg.norm(J['eye.L____head'] - J['eye.R____head'])
print('eye dist ratio', sh_)
HEAD_S = float(os.environ.get('HEAD_S', sh_))
A = HEAD_S * np.eye(3); T['Head'] = (A, ef - A @ em)
# neck: blend from torso at neck base to head at head joint -> use segment neck01 -> head joint mapped by those two transforms
hm_ = mj('head'); a2 = T['Head'][0] @ hm_ + T['Head'][1]
A, t = seg_T(nm, hm_, nf, a2, sp=sx); T['Neck'] = (A, t)
for side in 'LR':
    S = side
    A, t = seg_T(nm, mj(f'upperarm01.{S}'), nf, fpos(f'{S}_UpperArm'), sp=sx); T[f'{S}_Clavicle'] = (A, t)
    for n, (am, bm, a, b) in {'UpperArm': ('upperarm01', 'lowerarm01', 'UpperArm', 'Forearm'), 'Forearm': ('lowerarm01', 'wrist', 'Forearm', 'Hand'),
                              'Thigh': ('upperleg01', 'lowerleg01', 'Thigh', 'Calf'), 'Calf': ('lowerleg01', 'foot', 'Calf', 'Foot')}.items():
        T[f'{S}_{n}'] = seg_T(mj(f'{am}.{S}'), mj(f'{bm}.{S}'), fpos(f'{S}_{a}'), fpos(f'{S}_{b}'), sp=sx if n in ('Thigh', 'Calf') else None)
    T[f'{S}_Foot'] = seg_T(mj(f'foot.{S}'), mj(f'toe3-1.{S}'), fpos(f'{S}_Foot'), fpos(f'{S}_Toe0'), sp=sx)
    T[f'{S}_Toe0'] = T[f'{S}_Foot']
    # hand: kabsch on wrist + knuckles
    Pm = np.array([mj(f'wrist.{S}'), mj(f'finger2-1.{S}'), mj(f'finger3-1.{S}'), mj(f'finger5-1.{S}')])
    Pf = np.array([fpos(f'{S}_Hand'), fpos(f'{S}_Finger1'), fpos(f'{S}_Finger2'), fpos(f'{S}_Finger4')])
    Rh = kabsch(Pm, Pf)
    sH = np.linalg.norm(Pf[2] - Pf[0]) / np.linalg.norm(Pm[2] - Pm[0])
    T[f'{S}_Hand'] = seg_T(Pm[0], Pm[2], Pf[0], Pf[2], Rpre=Rh, sp=sH)
    for f in range(5):
        for k in range(3):
            g = f'{S}_Finger{f}' + ('' if k == 0 else str(k))
            am, bm = seg_mh(g); af, bf = seg_f(g)
            T[g] = seg_T(am, bm, af, bf, Rpre=Rh, sp=sH)
    print(S, 'hand scale', sH)
Wb = Wg.copy()
def deform(P, Wv):
    out = np.zeros_like(P)
    for g, i in gi.items():
        w = Wv[:, i]; m = w > 0
        if not m.any(): continue
        A, t = T[g]; out[m] += w[m, None] * (P[m] @ A.T + t)
    return out
Vf = deform(V, Wb)
np.savez("/home/user/rt/fit1.npz", V=Vf, Wg=Wg, groups=np.array(groups), bv=bv, Vraw=V, HA=T["Head"][0], Ht=T["Head"][1])
