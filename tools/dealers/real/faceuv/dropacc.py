# 예전 머리띠(덧붙인 장식) 삼각형 빼기: 실사 몸 점 14517..(장식 점 끝) 을 쓰는 삼각형을 인덱스에서 지움
import json, sys, numpy as np
d = sys.argv[1]; j = json.load(open(d + '/body.json')); b = open(d + '/body.bin', 'rb').read()
lay = j['layout']
def at(k, dt, w):
    o, n = lay[k]; return np.frombuffer(b[o:o + n], dt).reshape(-1, w).copy()
parts = {k: at(k, dt, w) for k, dt, w in (('pos', np.float32, 3), ('nrm', np.float32, 3), ('uv', np.float32, 2), ('sw', np.float32, 4), ('si', np.uint16, 4), ('ind', np.uint32, 3))}
I = parts['ind']; a0, a1 = 14517, 16215
bad = ((I >= a0) & (I < a1)).any(1); print('drop acc tris', int(bad.sum()))
parts['ind'] = I[~bad]
out = b''; nl = {}
for k in ('pos', 'nrm', 'uv', 'sw', 'si', 'ind'):
    bb = parts[k].tobytes(); nl[k] = [len(out), len(bb)]; out += bb; out += b'\0' * ((-len(out)) % 4)
j['layout'] = nl; j['tris'] = len(parts['ind']); j.pop('acc', None)
open(d + '/body.bin', 'wb').write(out); json.dump(j, open(d + '/body.json', 'w'))
