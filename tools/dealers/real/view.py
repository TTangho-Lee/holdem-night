# python helper: render meshes via headless chrome
import json, base64, subprocess, numpy as np, os, tempfile
def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def tri(F):
    out = []
    for f in F:
        for k in range(1, len(f) - 1): out.append([f[0], f[k], f[k + 1]])
    return np.array(out, np.uint32)
def show(meshes, cams, out, w=800, h=800, bg=0x606060):
    spec = {'w': w, 'h': h, 'bg': bg, 'cams': cams, 'meshes': []}
    for m in meshes:
        d = {'pos': b64(np.asarray(m['pos'], np.float32)), 'idx': b64(np.asarray(m['idx'], np.uint32)) if 'idx' in m else None}
        for k in ('color', 'wire', 'opacity', 'tex', 'flipY'):
            if k in m: d[k] = m[k]
        if 'uv' in m: d['uv'] = b64(np.asarray(m['uv'], np.float32))
        spec['meshes'].append(d)
    jf = tempfile.mktemp(suffix='.json'); json.dump(spec, open(jf, 'w'))
    r = subprocess.run(['node', '/home/user/rt/view.cjs', jf, out], capture_output=True, text=True)
    if r.returncode: print(r.stdout[-2000:], r.stderr[-2000:])
