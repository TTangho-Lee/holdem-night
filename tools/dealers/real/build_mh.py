import sys; sys.path.insert(0, '/home/user/rt'); from mhlib import *
V0, VT, F, FT, G = load_obj()
ts = [('macrodetails/universal-female-young-averagemuscle-averageweight', 1.0), ('macrodetails/asian-female-young', 1.0)]
V = apply_targets(V0, ts)
body = [k for k, g in enumerate(G) if g == 'body']
print('body faces', len(body), 'quads', sum(len(F[k]) == 4 for k in body))
print('height dm', V[:, 1].max() - V[:, 1].min(), V.min(0), V.max(0))
s = skeleton(); J = joint_pos(s, V)
for k in ['head____head', 'neck01____head', 'upperarm01.L____head', 'lowerarm01.L____head', 'wrist.L____head', 'spine05____head', 'spine04____head', 'spine03____head', 'spine02____head', 'spine01____head', 'upperleg01.L____head', 'lowerleg01.L____head', 'foot.L____head', 'clavicle.L____head', 'shoulder01.L____head']:
    print(k, np.round(J[k] * 10, 1))
np.savez('/home/user/rt/mh0.npz', V=V)
